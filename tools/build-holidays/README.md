# Mainland China holiday updates

Run `pnpm --filter @dayrail/build-holidays build` to refresh
`apps/web/src/data/holidays/zh-CN.json`. Run
`pnpm --filter @dayrail/build-holidays test` for offline regression tests.

The script reads the current and following years in Shanghai time from
[NateScarlet/holiday-cn](https://github.com/NateScarlet/holiday-cn).
Check each upstream year's `papers` links against the State Council notice.
Days off become `holiday` entries and shifted workdays become
`makeup-workday` entries. The generator also calculates eight observances
locally. Older years remain unchanged.

A missing or empty next year can wait until December 15, provided no
statutory entries for that year were already bundled. Missing current
data, invalid dates, duplicate days, unknown names or missing January 1
or October 1 holidays fail the run before the file is written. Add new
translations in `refresh.ts` if the official holiday names change.

## Weekly review

The Refresh mainland China holidays workflow runs Mondays at 10:17
Shanghai time. To run it manually, select the main branch in Actions.
A changed file produces a data-only branch and an issue linking to the
comparison. The branch name includes the file hash so repeat runs can
reuse it. Open the PR from that link, verify the notice, then merge after
CI and include it in a desktop release. Close the issue after publication.
The app reads this file at startup and makes no request to the feed.
