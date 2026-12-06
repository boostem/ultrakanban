# Routing tickets with Jev (TypeSafe AI)

An optional add-on, off by default and per board: when a ticket is claimed and doesn't set its own model or effort,
[Jev](https://typesafe.ai/blog/introducing-system-one-models-and-jev), TypeSafe AI's "System One" model, picks the
model and effort the agent works it at. Jev doesn't write text: it reads the ticket and returns typed answers with a
confidence, in well under a second and before the claim returns. A request that fails is left out and never fails the
claim.

## What it costs

About $0.0001 a ticket (input at $0.042 per million tokens, output free). Each Jev request is recorded in the
ticket's usage under the agent `jev`, so its cost counts there and on the Overview, but not as a run.

## Privacy

The ticket's title, description and tags are sent to TypeSafe. That is why routing is off by default and has to be
switched on for each board on its own. Check TypeSafe's terms before you do.

## Turning it on

1. Give the board a TypeSafe API key: set `TYPESAFE_API_KEY` (see [running.md](running.md)) or enter one on the Setup
   page. Without a key every Jev setting is hidden or greyed out and nothing else changes.
2. In Board settings, check **Route with Jev** with the mode **Dry run**: Jev's pick is recorded on each claim but
   never used.
3. After some tickets, compare Jev's picks with the similar-tickets suggestion and the board's default on the
   Overview.
4. If Jev does better, switch the mode to **On**.

Board settings also has the rule for when Jev and the similar-tickets suggestion disagree and **Only pick cheaper
settings**. The models Jev may pick (`jevModels`, all by default) and the confidence from which its pick is used
(`jevThreshold`, 0.7 by default) are API-only: set them with `PATCH /api/boards/:boardId` (see [API.md](API.md#boards)). Saving
Board settings leaves them as they are.

The order in which the ticket's own setting, Jev's pick, the suggestion and the board's default win is in
[API.md](API.md#routing).
