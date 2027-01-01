import HealthKit
import XCTest

/// Runs without the app and without access to Health: a failed read has to
/// throw, or the sync would take it for a day or a workout without data.
final class HealthQueriesTests: XCTestCase {
  private let store = HKHealthStore()
  private let heartRate = HKQuantityType.quantityType(forIdentifier: .heartRate)!
  private let everything = HKQuery.predicateForSamples(withStart: nil, end: nil, options: [])

  func testKeepsWhatWasRead() throws {
    XCTAssertEqual(try healthResult([1, 2], nil, orEmpty: []), [1, 2])
    XCTAssertEqual(try healthResult(nil, nil, orEmpty: []), [Int]())
  }

  func testReadsAsEmptyWhenThereIsNothingToRead() throws {
    for code in [HKError.Code.errorNoData, .errorAuthorizationNotDetermined] {
      XCTAssertEqual(try healthResult(nil, HKError(code), orEmpty: []), [Int](), "\(code)")
    }
  }

  func testThrowsWhenTheReadFailed() {
    let failures: [Error] = [
      HKError(.errorDatabaseInaccessible), HKError(.errorAuthorizationDenied), HKError(.unknownError),
      // Same number as errorAuthorizationNotDetermined, from somewhere else
      NSError(domain: NSCocoaErrorDomain, code: HKError.Code.errorAuthorizationNotDetermined.rawValue),
    ]
    for failure in failures {
      // Values read before the failure are not the whole answer
      XCTAssertThrowsError(try healthResult([1], failure, orEmpty: []), "\(failure)")
    }
  }

  // HealthKit refuses every query of a process without its entitlement

  func testSamplesThrow() async {
    await assertThrows {
      _ = try await self.store.samples(self.heartRate, as: HKQuantitySample.self, matching: self.everything)
    }
  }

  func testSeriesValuesThrow() async {
    let perMinute = HKUnit.count().unitDivided(by: .minute())
    let sample = HKQuantitySample(
      type: heartRate, quantity: HKQuantity(unit: perMinute, doubleValue: 60), start: Date(), end: Date())
    await assertThrows { _ = try await self.store.seriesValues(of: sample) }
  }

  func testDailyStatisticsThrow() async {
    let today = Calendar.current.startOfDay(for: Date())
    await assertThrows {
      _ = try await self.store.dailyStatistics(
        self.heartRate, options: .discreteAverage, from: today, to: today.addingTimeInterval(86400))
    }
  }

  private func assertThrows(
    _ read: () async throws -> Void, file: StaticString = #filePath, line: UInt = #line
  ) async {
    do {
      try await read()
      XCTFail("The failed read passed for an empty one", file: file, line: line)
    } catch {}
  }
}
