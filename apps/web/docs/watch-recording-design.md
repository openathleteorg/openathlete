# Recording on the Apple Watch: design question

Status: **a question, not a plan.** Nothing here is built. This note asks whether an OpenAthlete app on the Apple Watch that records activities fits the project, before anyone writes code for it.

## The idea

A small watchOS app, shipped inside the iOS app, that records a run, trail run, hike or ride and shows the figures OpenAthlete works with while the athlete is moving.

Two reasons:

1. **The figures.** We know of no watch app that shows OpenAthlete's own figures during an activity: normalised graded pace as the platform computes it, vertical speed, and the athlete's zones from their OpenAthlete profile. Apple's Workout app has its own set of metrics and its own zones.
2. **No detour.** An activity would be recorded in OpenAthlete's own app and reach the athlete's instance through the import that already exists, with no other app or service in between.

## What the athlete would see

- Start, pause, resume, lap, stop.
- Data pages with **1 to 8 fields each**, in a grid of two columns. The athlete chooses the fields and their order, per sport.
- A first catalogue of fields: time, distance, pace, lap pace, normalised graded pace, heart rate and zone, power, cadence, altitude, climb, descent, vertical speed, slope.

Eight fields on a small watch may be too many to read. Screenshots from the simulator would settle that before the layout is fixed.

## How it would work

- The watch records with `HKWorkoutSession` and `HKLiveWorkoutBuilder` and **saves the workout to Apple Health**. The Apple Health import of the iPhone app (#103) then brings it to the instance like any other workout. No account, token or network call on the watch.
- The field configuration is edited in the iPhone app and sent to the watch with WatchConnectivity; the web layer hands it to a small native plugin, as agreed for scheduling in #250.
- The figures are computed in a Swift package without UI, so they can be tested in CI and kept in line with the definitions in `libs/shared`.

## What it would change for the project

This is the part to weigh, and the reason for asking first:

- **Writing to Health.** Today the app only reads from Health. Recording needs the permission to write workouts, a new line in the permission sheet and in the App Store review.
- **A second target.** A watchOS target in the Xcode project, with its own bundle identifier, signing in the release workflow, and its own App Store review.
- **Testing.** The simulator has no real heart rate or GPS. Someone with a paired iPhone and Watch has to try each release.
- **Maintenance.** Swift code that follows watchOS releases, in a project that is mostly TypeScript.

## What we can and cannot contribute

- We can write the Swift package, the watch app and the plugin, with unit tests, a simulator build on a macOS runner in CI, and simulator screenshots of the data pages in each PR.
- We **cannot** build or run it on a device ourselves for now: the Apple developer account on our side is not active, and we have never worked with Xcode. Device testing would depend on a TestFlight build and on testers, as for #250.

## If the idea fits: small steps

1. The Swift package: field catalogue, page layout, the figures, with tests. No target, no permission.
2. The watch app with start, pause, stop and one fixed page; saves to Health. Behind early access.
3. Configurable pages, chosen in the iPhone app.
4. Later, and only if wanted: the steps of a planned session on the watch, the route, alerts at the end of an interval.

Each step would be its own PR on current `main`, with the strings in all 8 locales.

## Relation to #250

#250 sends planned sessions to Apple's Workout app through WorkoutKit. That stays useful with or without this: an athlete who is happy with Apple's Workout app needs nothing more. This idea is for athletes who want OpenAthlete's figures on the wrist while they move.

## The question

Does a recording app on the watch fit where you want the iOS app to go? If not, or not now, that is a fine answer, and this PR can simply be closed.
