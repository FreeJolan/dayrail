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

## Weekly publication

The Refresh mainland China holidays workflow checks the feed on Mondays
at 10:17 Shanghai time. To run it manually, select main in Actions.
Nonempty schedules must cite an official gov.cn notice. A changed table
triggers a patch bump if the desktop version matches the latest public
release. The bot opens a PR containing the table and four version files.
The workflow runs CI on that commit, checks the base, head, bot author
and changed files, then merges. If the base changed, start a fresh run
on main. Clients read the raw JSON on main as soon as it is available.

The workflow verifies the merged tree, tags the merge and calls the
desktop release workflow. It publishes only after all four builds succeed
and the draft has the expected installers, updater URLs and matching
signature files. A newer public release blocks publication. Use Re-run
failed jobs on the original run to retry transient failures after merge.
Normal tag pushes still create drafts for manual publication.

## Client behavior

Settings > Appearance lets each device check automatically or on demand.
When mainland China is enabled, the default is one background check per
24 hours. After a failure, the client uses the bundle and retries after
one hour. Manual checks bypass the interval. The client validates
downloaded and cached calendars before use. Only the public calendar is
requested. No account credentials or user data accompany the request.
