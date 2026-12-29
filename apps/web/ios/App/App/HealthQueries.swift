import CoreLocation
import Foundation
import HealthKit

/// HealthKit's queries as async functions that throw when the read fails.
/// "Could not read" (the phone is locked, the Health database is busy) must
/// never pass for "nothing there": the sync would send a workout without its
/// heart rate, or skip a day, and then move past it.
extension HKHealthStore {
  /// The samples of one type, from the oldest to the newest
  func samples<Sample: HKSample>(
    _ type: HKSampleType, as _: Sample.Type, matching predicate: NSPredicate
  ) async throws -> [Sample] {
    try await withCheckedThrowingContinuation { continuation in
      let query = HKSampleQuery(
        sampleType: type, predicate: predicate, limit: HKObjectQueryNoLimit,
        sortDescriptors: [NSSortDescriptor(key: HKSampleSortIdentifierStartDate, ascending: true)]
      ) { _, samples, error in
        continuation.resume(
          with: Result { try healthResult(samples as? [Sample], error, orEmpty: []) })
      }
      execute(query)
    }
  }

  /// The values inside a series sample, each with its own time
  func seriesValues(of sample: HKQuantitySample) async throws -> [(HKQuantity, DateInterval)] {
    try await withCheckedThrowingContinuation { continuation in
      var values: [(HKQuantity, DateInterval)] = []
      var finished = false
      let query = HKQuantitySeriesSampleQuery(
        quantityType: sample.quantityType, predicate: HKQuery.predicateForObject(with: sample.uuid)
      ) { _, quantity, interval, _, done, error in
        guard !finished else { return }
        if let quantity = quantity, let interval = interval { values.append((quantity, interval)) }
        guard done || error != nil else { return }
        finished = true
        continuation.resume(with: Result { try healthResult(values, error, orEmpty: []) })
      }
      execute(query)
    }
  }

  /// The GPS points of a workout route
  func locations(of route: HKWorkoutRoute) async throws -> [CLLocation] {
    try await withCheckedThrowingContinuation { continuation in
      var points: [CLLocation] = []
      var finished = false
      let query = HKWorkoutRouteQuery(route: route) { _, batch, done, error in
        guard !finished else { return }
        points += batch ?? []
        guard done || error != nil else { return }
        finished = true
        continuation.resume(with: Result { try healthResult(points, error, orEmpty: []) })
      }
      execute(query)
    }
  }

  /// One value a day, from midnight `from` to midnight `to`; nil without data
  func dailyStatistics(
    _ type: HKQuantityType, options: HKStatisticsOptions, from: Date, to: Date
  ) async throws -> HKStatisticsCollection? {
    try await withCheckedThrowingContinuation { continuation in
      let query = HKStatisticsCollectionQuery(
        quantityType: type,
        quantitySamplePredicate: HKQuery.predicateForSamples(withStart: from, end: to, options: []),
        options: options, anchorDate: from, intervalComponents: DateComponents(day: 1))
      query.initialResultsHandler = { _, collection, error in
        continuation.resume(with: Result { try healthResult(collection, error, orEmpty: nil) })
      }
      execute(query)
    }
  }
}

/// What a query found, or its error. Two errors only mean "nothing to read":
/// no data, and a type the user was never asked about (one added by an update
/// of the app), which would otherwise block every sync. A type they refused
/// gives no error at all.
func healthResult<Value>(_ value: Value?, _ error: Error?, orEmpty empty: Value) throws -> Value {
  guard let error = error else { return value ?? empty }
  switch (error as? HKError)?.code {
  case .errorNoData, .errorAuthorizationNotDetermined: return empty
  default: throw error
  }
}
