import Capacitor
import CoreLocation
import Foundation
import HealthKit

/// Reads workouts and daily values from Apple Health for the web app, which
/// sends them to the athlete's instance (src/utils/apple-health.ts). Read
/// only: the app never writes to Health.
@objc(AppleHealthPlugin)
public class AppleHealthPlugin: CAPPlugin, CAPBridgedPlugin {
  public let identifier = "AppleHealthPlugin"
  public let jsName = "AppleHealth"
  public let pluginMethods: [CAPPluginMethod] = [
    CAPPluginMethod(name: "isAvailable", returnType: CAPPluginReturnPromise),
    CAPPluginMethod(name: "requestAuthorization", returnType: CAPPluginReturnPromise),
    CAPPluginMethod(name: "readWorkouts", returnType: CAPPluginReturnPromise),
    CAPPluginMethod(name: "readDailyMetrics", returnType: CAPPluginReturnPromise),
  ]

  private let store = HKHealthStore()

  private var readTypes: Set<HKObjectType> {
    var types: Set<HKObjectType> = [
      HKObjectType.workoutType(),
      HKSeriesType.workoutRoute(),
      HKObjectType.categoryType(forIdentifier: .sleepAnalysis)!,
    ]
    var quantities: [HKQuantityTypeIdentifier] = [
      .heartRate, .distanceWalkingRunning, .distanceCycling, .distanceSwimming,
      .activeEnergyBurned, .restingHeartRate, .heartRateVariabilitySDNN, .bodyMass,
      .bodyFatPercentage, .vo2Max, .stepCount, .respiratoryRate, .oxygenSaturation,
    ]
    if #available(iOS 16.0, *) { quantities.append(.runningPower) }
    if #available(iOS 17.0, *) { quantities += [.cyclingPower, .cyclingCadence] }
    for id in quantities { types.insert(HKObjectType.quantityType(forIdentifier: id)!) }
    return types
  }

  @objc func isAvailable(_ call: CAPPluginCall) {
    call.resolve(["available": HKHealthStore.isHealthDataAvailable()])
  }

  /// Shows Apple's permission sheet the first time. iOS never says what the
  /// user allowed: a type they refused simply reads as empty.
  @objc func requestAuthorization(_ call: CAPPluginCall) {
    guard HKHealthStore.isHealthDataAvailable() else {
      call.reject("Health data is not available on this device", "UNAVAILABLE")
      return
    }
    store.requestAuthorization(toShare: nil, read: readTypes) { _, error in
      if let error = error {
        call.reject(error.localizedDescription, "AUTHORIZATION_FAILED")
      } else {
        call.resolve()
      }
    }
  }

  // MARK: - Workouts

  /// Workouts added to Health since `anchor` (all of them since `since` the
  /// first time), `limit` at a time, each written as a TCX file. The web app
  /// keeps the returned anchor once it has sent them all.
  @objc func readWorkouts(_ call: CAPPluginCall) {
    let since = call.getString("since").flatMap(Self.parseDate) ?? Date().addingTimeInterval(-30 * 86400)
    let limit = max(1, min(call.getInt("limit") ?? 10, 50))
    var anchor: HKQueryAnchor?
    if let encoded = call.getString("anchor"), let data = Data(base64Encoded: encoded) {
      anchor = try? NSKeyedUnarchiver.unarchivedObject(ofClass: HKQueryAnchor.self, from: data)
    }
    let predicate = HKQuery.predicateForSamples(withStart: since, end: nil, options: .strictStartDate)
    let query = HKAnchoredObjectQuery(
      type: HKObjectType.workoutType(), predicate: predicate, anchor: anchor, limit: limit
    ) { [weak self] _, samples, _, newAnchor, error in
      guard let self = self else { return }
      if let error = error {
        call.reject(error.localizedDescription, "READ_FAILED")
        return
      }
      let workouts = (samples as? [HKWorkout]) ?? []
      Task {
        var results: [[String: Any]] = []
        for workout in workouts {
          results.append(await self.describe(workout))
        }
        var encodedAnchor: Any = NSNull()
        if let newAnchor = newAnchor,
          let data = try? NSKeyedArchiver.archivedData(withRootObject: newAnchor, requiringSecureCoding: true)
        {
          encodedAnchor = data.base64EncodedString()
        }
        call.resolve(["workouts": results, "anchor": encodedAnchor, "more": workouts.count == limit])
      }
    }
    store.execute(query)
  }

  private func describe(_ workout: HKWorkout) async -> [String: Any] {
    let sport = Self.sport(of: workout)
    let distanceType: HKQuantityTypeIdentifier? = {
      switch workout.workoutActivityType {
      case .cycling, .handCycling: return .distanceCycling
      case .swimming: return .distanceSwimming
      case .running, .walking, .hiking, .wheelchairRunPace, .wheelchairWalkPace: return .distanceWalkingRunning
      default: return nil
      }
    }()
    async let heartRate = samples(
      .heartRate, unit: HKUnit.count().unitDivided(by: .minute()), in: workout, anySource: true)
    async let distance = distanceSamples(distanceType, workout)
    async let power = powerSamples(workout)
    async let cadence = cadenceSamples(workout)
    async let route = locations(of: workout)
    let series = await Series(
      heartRate: heartRate, distance: distance, power: power, cadence: cadence, route: route)
    return [
      "id": workout.uuid.uuidString.lowercased(),
      "sport": sport,
      "startDate": Self.iso(workout.startDate),
      "endDate": Self.iso(workout.endDate),
      "source": workout.sourceRevision.source.name,
      "tcx": Self.tcx(workout, series: series),
    ]
  }

  private func distanceSamples(_ id: HKQuantityTypeIdentifier?, _ workout: HKWorkout) async -> [Sample] {
    guard let id = id else { return [] }
    return await samples(id, unit: .meter(), in: workout)
  }

  private func powerSamples(_ workout: HKWorkout) async -> [Sample] {
    if #available(iOS 17.0, *), workout.workoutActivityType == .cycling {
      return await samples(.cyclingPower, unit: .watt(), in: workout)
    }
    if #available(iOS 16.0, *), workout.workoutActivityType == .running {
      return await samples(.runningPower, unit: .watt(), in: workout)
    }
    return []
  }

  private func cadenceSamples(_ workout: HKWorkout) async -> [Sample] {
    if #available(iOS 17.0, *), workout.workoutActivityType == .cycling {
      return await samples(.cyclingCadence, unit: HKUnit.count().unitDivided(by: .minute()), in: workout)
    }
    return []
  }

  struct Sample {
    let start: Date
    let end: Date
    let value: Double
    var source = ""
  }

  struct Series {
    let heartRate: [Sample]
    let distance: [Sample]
    let power: [Sample]
    let cadence: [Sample]
    let route: [CLLocation]
  }

  /// The workout's own samples, else those its app recorded during it: the
  /// iPhone and the Watch both count distance, and only one may be kept.
  /// Heart rate (`anySource`) falls back to the source that wrote the most
  /// samples during the workout: when a third-party app records it, the
  /// Watch saves heart rate under its own source, not tied to the workout.
  private func samples(
    _ id: HKQuantityTypeIdentifier, unit: HKUnit, in workout: HKWorkout, anySource: Bool = false
  ) async -> [Sample] {
    let own = await query(id, unit: unit, HKQuery.predicateForObjects(from: workout))
    if !own.isEmpty { return own }
    let during = HKQuery.predicateForSamples(withStart: workout.startDate, end: workout.endDate, options: [])
    if anySource {
      let all = await query(id, unit: unit, during)
      let counts = Dictionary(grouping: all, by: \.source).mapValues(\.count)
      guard let source = counts.max(by: { $0.value < $1.value })?.key else { return [] }
      return all.filter { $0.source == source }
    }
    return await query(
      id, unit: unit,
      NSCompoundPredicate(andPredicateWithSubpredicates: [
        during, HKQuery.predicateForObjects(from: [workout.sourceRevision.source]),
      ]))
  }

  private func query(_ id: HKQuantityTypeIdentifier, unit: HKUnit, _ predicate: NSPredicate) async -> [Sample] {
    guard let type = HKObjectType.quantityType(forIdentifier: id) else { return [] }
    let found: [HKQuantitySample] = await withCheckedContinuation { continuation in
      let query = HKSampleQuery(
        sampleType: type, predicate: predicate, limit: HKObjectQueryNoLimit,
        sortDescriptors: [NSSortDescriptor(key: HKSampleSortIdentifierStartDate, ascending: true)]
      ) { _, results, _ in
        continuation.resume(returning: (results as? [HKQuantitySample]) ?? [])
      }
      store.execute(query)
    }
    var samples: [Sample] = []
    for sample in found {
      let whole = Sample(
        start: sample.startDate, end: sample.endDate, value: sample.quantity.doubleValue(for: unit),
        source: sample.sourceRevision.source.bundleIdentifier)
      guard sample.count > 1 else {
        samples.append(whole)
        continue
      }
      let parts = await quantities(of: sample, type: type, unit: unit)
      samples += parts.isEmpty ? [whole] : parts
    }
    return samples.sorted { $0.start < $1.start }
  }

  /// The values of a series sample. Workout apps save heart rate (and
  /// distance, power, cadence) as series spanning minutes; read whole, each
  /// gave one value at its start, most track points went without heart rate
  /// and the instance dropped the channel as too sparse (#270).
  private func quantities(of sample: HKQuantitySample, type: HKQuantityType, unit: HKUnit) async -> [Sample] {
    let source = sample.sourceRevision.source.bundleIdentifier
    return await withCheckedContinuation { continuation in
      var parts: [Sample] = []
      var finished = false
      let query = HKQuantitySeriesSampleQuery(
        quantityType: type, predicate: HKQuery.predicateForObject(with: sample.uuid)
      ) { _, quantity, interval, _, done, error in
        guard !finished else { return }
        if let quantity = quantity, let interval = interval {
          parts.append(
            Sample(
              start: interval.start, end: interval.end, value: quantity.doubleValue(for: unit), source: source))
        }
        if done || error != nil {
          finished = true
          continuation.resume(returning: parts)
        }
      }
      store.execute(query)
    }
  }

  private func locations(of workout: HKWorkout) async -> [CLLocation] {
    let routes: [HKWorkoutRoute] = await withCheckedContinuation { continuation in
      let query = HKSampleQuery(
        sampleType: HKSeriesType.workoutRoute(), predicate: HKQuery.predicateForObjects(from: workout),
        limit: HKObjectQueryNoLimit, sortDescriptors: nil
      ) { _, results, _ in
        continuation.resume(returning: (results as? [HKWorkoutRoute]) ?? [])
      }
      store.execute(query)
    }
    var all: [CLLocation] = []
    for route in routes {
      all += await withCheckedContinuation { (continuation: CheckedContinuation<[CLLocation], Never>) in
        var points: [CLLocation] = []
        var finished = false
        let query = HKWorkoutRouteQuery(route: route) { _, batch, done, error in
          guard !finished else { return }
          points += batch ?? []
          if done || error != nil {
            finished = true
            continuation.resume(returning: points)
          }
        }
        store.execute(query)
      }
    }
    return all.sorted { $0.timestamp < $1.timestamp }
  }

  // MARK: - TCX

  /// Points past this many are thinned out: the API takes 100,000.
  static let maxPoints = 50_000
  /// A sensor value is no longer shown on points this long after its sample ends.
  static let holdSeconds: TimeInterval = 60

  /// The workout as one TCX lap: timer time (pauses excluded), distance and
  /// calories from the summary, and a track point at each GPS fix (else at
  /// each sensor sample) carrying the latest value of every sensor.
  static func tcx(_ workout: HKWorkout, series: Series) -> String {
    let start = workout.startDate
    let end = workout.endDate
    let inside = { (date: Date) in date >= start && date <= end }
    let route = series.route.filter { inside($0.timestamp) && $0.horizontalAccuracy >= 0 }
    var times: [Date] =
      !route.isEmpty ? route.map(\.timestamp)
      : !series.heartRate.isEmpty ? series.heartRate.map(\.start)
      : series.distance.map(\.end)
    times = times.filter(inside)
    if times.count > maxPoints {
      let step = Int((Double(times.count) / Double(maxPoints)).rounded(.up))
      times = stride(from: 0, to: times.count, by: step).map { times[$0] }
    }

    // Distance grows through each sample, from its start to its end
    var distanceAt: [(Date, Double)] = []
    var total = 0.0
    for sample in series.distance.filter({ inside($0.end) }) {
      if distanceAt.isEmpty { distanceAt.append((sample.start, 0)) }
      total += sample.value
      distanceAt.append((sample.end, total))
    }

    var routeIndex = 0
    var cursors = [0, 0, 0]
    var distanceIndex = 0
    var points = ""
    for time in times {
      var point = "<Trackpoint><Time>\(iso(time))</Time>"
      while routeIndex + 1 < route.count && route[routeIndex + 1].timestamp <= time { routeIndex += 1 }
      if let location = route.indices.contains(routeIndex) ? route[routeIndex] : nil,
        abs(location.timestamp.timeIntervalSince(time)) < 1
      {
        point +=
          "<Position><LatitudeDegrees>\(location.coordinate.latitude)</LatitudeDegrees><LongitudeDegrees>\(location.coordinate.longitude)</LongitudeDegrees></Position>"
        if location.verticalAccuracy >= 0 {
          point += "<AltitudeMeters>\(round1(location.altitude))</AltitudeMeters>"
        }
      }
      if !distanceAt.isEmpty, time >= distanceAt[0].0 {
        while distanceIndex + 1 < distanceAt.count && distanceAt[distanceIndex + 1].0 <= time { distanceIndex += 1 }
        var meters = distanceAt[distanceIndex].1
        if distanceIndex + 1 < distanceAt.count {
          let (from, a) = distanceAt[distanceIndex]
          let (to, b) = distanceAt[distanceIndex + 1]
          let span = to.timeIntervalSince(from)
          if span > 0 { meters = a + (b - a) * time.timeIntervalSince(from) / span }
        }
        point += "<DistanceMeters>\(round1(meters))</DistanceMeters>"
      }
      let held = [series.heartRate, series.cadence, series.power].enumerated().map {
        index, samples -> Double? in
        while cursors[index] + 1 < samples.count && samples[cursors[index] + 1].start <= time { cursors[index] += 1 }
        guard let sample = samples.indices.contains(cursors[index]) ? samples[cursors[index]] : nil,
          sample.start <= time, time.timeIntervalSince(sample.end) <= holdSeconds
        else { return nil }
        return sample.value
      }
      if let bpm = held[0] { point += "<HeartRateBpm><Value>\(Int(bpm.rounded()))</Value></HeartRateBpm>" }
      if let rpm = held[1] { point += "<Cadence>\(Int(rpm.rounded()))</Cadence>" }
      if let watts = held[2] {
        point += "<Extensions><TPX xmlns=\"http://www.garmin.com/xmlschemas/ActivityExtension/v2\"><Watts>\(Int(watts.rounded()))</Watts></TPX></Extensions>"
      }
      points += point + "</Trackpoint>"
    }

    var lap = "<TotalTimeSeconds>\(round1(workout.duration))</TotalTimeSeconds>"
    if let meters = workout.totalDistance?.doubleValue(for: .meter()), meters > 0 {
      lap += "<DistanceMeters>\(round1(meters))</DistanceMeters>"
    }
    if let kcal = energy(workout) { lap += "<Calories>\(Int(kcal.rounded()))</Calories>" }
    if !points.isEmpty { lap += "<Track>\(points)</Track>" }
    let sport = workout.workoutActivityType == .running ? "Running"
      : workout.workoutActivityType == .cycling ? "Biking" : "Other"
    return """
      <?xml version="1.0" encoding="UTF-8"?>
      <TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2"><Activities><Activity Sport="\(sport)"><Id>\(iso(start))</Id><Lap StartTime="\(iso(start))">\(lap)</Lap><Creator xsi:type="Device_t" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><Name>\(xmlEscape(workout.sourceRevision.source.name))</Name></Creator></Activity></Activities></TrainingCenterDatabase>
      """
  }

  private static func energy(_ workout: HKWorkout) -> Double? {
    if #available(iOS 16.0, *),
      let type = HKQuantityType.quantityType(forIdentifier: .activeEnergyBurned),
      let sum = workout.statistics(for: type)?.sumQuantity()
    {
      return sum.doubleValue(for: .kilocalorie())
    }
    return nil
  }

  /// HealthKit's activity types, as OpenAthlete's sports
  static func sport(of workout: HKWorkout) -> String {
    let indoor = (workout.metadata?[HKMetadataKeyIndoorWorkout] as? Bool) == true
    switch workout.workoutActivityType {
    case .running: return indoor ? "VIRTUAL_RUN" : "RUNNING"
    case .cycling: return indoor ? "VIRTUAL_RIDE" : "CYCLING"
    case .swimming: return "SWIMMING"
    case .walking: return "WALK"
    case .hiking: return "HIKING"
    case .rowing: return indoor ? "VIRTUAL_ROW" : "ROWING"
    case .elliptical: return "ELLIPTICAL"
    case .stairClimbing, .stairs, .stepTraining: return "STAIR_STEPPER"
    case .traditionalStrengthTraining, .functionalStrengthTraining: return "STRENGTH"
    case .crossTraining, .mixedCardio: return "WORKOUT"
    case .highIntensityIntervalTraining: return "HIGH_INTENSITY_INTERVAL_TRAINING"
    case .yoga: return "YOGA"
    case .pilates: return "PILATES"
    case .flexibility, .cooldown, .preparationAndRecovery: return "MOBILITY"
    case .crossCountrySkiing: return "NORDIC_SKI"
    case .downhillSkiing: return "ALPINE_SKI"
    case .snowboarding: return "SNOWBOARD"
    case .skatingSports: return "ICE_SKATE"
    case .climbing: return "ROCK_CLIMBING"
    case .paddleSports: return "KAYAKING"
    case .surfingSports: return "SURFING"
    case .sailing: return "SAIL"
    case .golf: return "GOLF"
    case .tennis: return "TENNIS"
    case .tableTennis: return "TABLE_TENNIS"
    case .badminton: return "BADMINTON"
    case .squash: return "SQUASH"
    case .racquetball: return "RACQUETBALL"
    case .pickleball: return "PICKLEBALL"
    case .soccer: return "SOCCER"
    case .martialArts, .boxing, .kickboxing, .wrestling: return "MARTIAL_ARTS"
    case .handCycling: return "HANDCYCLE"
    case .wheelchairRunPace, .wheelchairWalkPace: return "WHEELCHAIR"
    case .snowSports: return "SNOWSHOE"
    default: return "OTHER"
    }
  }

  // MARK: - Daily values

  /// Daily values from `from` to `to` (YYYY-MM-DD, the phone's calendar), as
  /// OpenAthlete metric types in their units. Health merges what the iPhone
  /// and the Watch both count; sleep is the longest-sleeping source's night,
  /// given to the day it ends.
  @objc func readDailyMetrics(_ call: CAPPluginCall) {
    let calendar = Calendar.current
    guard let from = call.getString("from").flatMap(Self.parseDay),
      let to = call.getString("to").flatMap(Self.parseDay)
    else {
      call.reject("from and to are required (YYYY-MM-DD)", "INVALID")
      return
    }
    let end = calendar.date(byAdding: .day, value: 1, to: to)!
    let percent = HKUnit.percent()
    let perMinute = HKUnit.count().unitDivided(by: .minute())
    let daily: [(HKQuantityTypeIdentifier, String, HKStatisticsOptions, HKUnit, Double)] = [
      (.restingHeartRate, "HR_REST", .discreteAverage, perMinute, 1),
      (.heartRateVariabilitySDNN, "SNAPSHOT_SDNN", .discreteAverage, .secondUnit(with: .milli), 1),
      (.bodyMass, "WEIGHT", .mostRecent, .gramUnit(with: .kilo), 1),
      (.bodyFatPercentage, "BODY_FAT", .mostRecent, percent, 100),
      (.vo2Max, "VO2MAX", .mostRecent, HKUnit(from: "ml/kg*min"), 1),
      (.stepCount, "DAILY_STEPS", .cumulativeSum, .count(), 1),
      (.activeEnergyBurned, "DAILY_ACTIVE_CALORIES", .cumulativeSum, .kilocalorie(), 1),
      (.respiratoryRate, "RESPIRATION_RATE_AVG", .discreteAverage, perMinute, 1),
      (.oxygenSaturation, "PULSE_OX_AVG", .discreteAverage, percent, 100),
    ]
    Task {
      var metrics: [[String: Any]] = []
      for (id, type, options, unit, factor) in daily {
        for (day, value) in await self.statistics(id, options: options, unit: unit, from: from, to: end) {
          metrics.append(["type": type, "date": day, "value": value * factor])
        }
      }
      metrics += await self.sleep(from: from, to: end)
      call.resolve(["metrics": metrics])
    }
  }

  private func statistics(
    _ id: HKQuantityTypeIdentifier, options: HKStatisticsOptions, unit: HKUnit, from: Date, to: Date
  ) async -> [(String, Double)] {
    guard let type = HKObjectType.quantityType(forIdentifier: id) else { return [] }
    return await withCheckedContinuation { continuation in
      let query = HKStatisticsCollectionQuery(
        quantityType: type,
        quantitySamplePredicate: HKQuery.predicateForSamples(withStart: from, end: to, options: []),
        options: options, anchorDate: from, intervalComponents: DateComponents(day: 1))
      query.initialResultsHandler = { _, collection, _ in
        var values: [(String, Double)] = []
        collection?.enumerateStatistics(from: from, to: to) { statistics, _ in
          let quantity: HKQuantity? =
            options.contains(.cumulativeSum) ? statistics.sumQuantity()
            : options.contains(.mostRecent) ? statistics.mostRecentQuantity()
            : statistics.averageQuantity()
          if let quantity = quantity {
            values.append((Self.day(statistics.startDate), quantity.doubleValue(for: unit)))
          }
        }
        continuation.resume(returning: values)
      }
      store.execute(query)
    }
  }

  private func sleep(from: Date, to: Date) async -> [[String: Any]] {
    guard let type = HKObjectType.categoryType(forIdentifier: .sleepAnalysis) else { return [] }
    // A night ending on `from` starts the evening before
    let samples: [HKCategorySample] = await withCheckedContinuation { continuation in
      let query = HKSampleQuery(
        sampleType: type,
        predicate: HKQuery.predicateForSamples(
          withStart: from.addingTimeInterval(-12 * 3600), end: to.addingTimeInterval(-6 * 3600), options: []),
        limit: HKObjectQueryNoLimit, sortDescriptors: nil
      ) { _, results, _ in
        continuation.resume(returning: (results as? [HKCategorySample]) ?? [])
      }
      store.execute(query)
    }
    // Night of day D: what ends between 18:00 the day before and 18:00 on D
    var nights: [String: [String: [Int: TimeInterval]]] = [:]
    for sample in samples {
      let night = Self.day(sample.endDate.addingTimeInterval(6 * 3600))
      let source = sample.sourceRevision.source.bundleIdentifier
      nights[night, default: [:]][source, default: [:]][sample.value, default: 0] +=
        sample.endDate.timeIntervalSince(sample.startDate)
    }
    // HKCategoryValueSleepAnalysis: 0 in bed, 1 asleep, 2 awake, 3 core, 4 deep, 5 REM
    let asleep = [1, 3, 4, 5]
    var metrics: [[String: Any]] = []
    let sleptIn = { (stages: [Int: TimeInterval]) in asleep.compactMap { stages[$0] }.reduce(0, +) }
    for (night, sources) in nights where night >= Self.day(from) && night < Self.day(to) {
      // Sources overlap (Watch, iPhone, sleep apps): one source per night
      guard let stages = sources.values.max(by: { sleptIn($0) < sleptIn($1) }) else { continue }
      let hours = { (keys: [Int]) in keys.compactMap { stages[$0] }.reduce(0, +) / 3600 }
      let total = hours(asleep)
      guard total > 0 else { continue }
      metrics.append(["type": "SLEEP_DURATION", "date": night, "value": total])
      // Stages only when the source recorded them (Apple Watch, iOS 16+)
      if hours([3, 4, 5]) > 0 {
        metrics.append(["type": "SLEEP_LIGHT_DURATION", "date": night, "value": hours([3])])
        metrics.append(["type": "SLEEP_DEEP_DURATION", "date": night, "value": hours([4])])
        metrics.append(["type": "SLEEP_REM_DURATION", "date": night, "value": hours([5])])
        metrics.append(["type": "SLEEP_AWAKE_DURATION", "date": night, "value": hours([2])])
      }
    }
    return metrics
  }

  // MARK: - Formatting

  private static func iso(_ date: Date) -> String {
    let formatter = ISO8601DateFormatter()
    formatter.formatOptions = [.withInternetDateTime]
    return formatter.string(from: date)
  }

  private static func parseDate(_ value: String) -> Date? {
    let formatter = ISO8601DateFormatter()
    formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    return formatter.date(from: value) ?? ISO8601DateFormatter().date(from: value)
  }

  private static func dayFormatter() -> DateFormatter {
    let formatter = DateFormatter()
    formatter.calendar = Calendar(identifier: .gregorian)
    formatter.locale = Locale(identifier: "en_US_POSIX")
    formatter.timeZone = TimeZone.current
    formatter.dateFormat = "yyyy-MM-dd"
    return formatter
  }

  private static func day(_ date: Date) -> String { dayFormatter().string(from: date) }
  private static func parseDay(_ value: String) -> Date? { dayFormatter().date(from: value) }
  private static func round1(_ value: Double) -> Double { (value * 10).rounded() / 10 }

  private static func xmlEscape(_ value: String) -> String {
    value.replacingOccurrences(of: "&", with: "&amp;").replacingOccurrences(of: "<", with: "&lt;")
      .replacingOccurrences(of: ">", with: "&gt;")
  }
}
