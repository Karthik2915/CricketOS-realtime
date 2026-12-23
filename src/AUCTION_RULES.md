# Auction rules

## Setup
- The organizer enters how many captains will take part when creating the tournament (auction enabled). One captain per team.
- Scheduling or starting is locked until every team has a captain **and** the player sheet is uploaded.
- The organizer uploads an Excel (.xlsx) sheet with the columns `Name`, `Age`, `Category`. Category is `Marquee`, `Set 1` or `Set 2`. A template is served at `/player-sheet-template.xlsx`.
- The organizer sets a base bid per category and the purse per team when uploading. Re-uploading replaces the list until the auction starts.
- The auction starts at the scheduled time (checked every 5 seconds by the server) or immediately with "Start now". Every team's purse is set to the initial purse at that moment.

## Order of play
- Categories run in order: Marquee, then Set 1, then Set 2.
- Within a category the organizer draws the next player; the server picks at random from that category's `pending` players only.
- The next category opens only when every player in the current one is resolved (sold or unsold). Unsold players are not re-auctioned yet.
- When no pending players remain the auction becomes `completed`.

## Bidding
- The first bid on a player is exactly the category base bid. Every later bid is the current bid + 10 (`config.increment`). Captains press one button; they never type an amount.
- Bids are rejected for: insufficient purse, full squad, bidding while already leading, having backed off, non-live auction, non-captain.
- Concurrent bids resolve by compare-and-set on `currentLot.highBid`; the loser gets 409 OUTBID.

## Back off
- A captain can **back off** from the current player. They cannot bid on that player again. The current highest bidder cannot back off.
- A captain who is outbid after bidding has not backed off, and is waited on again.
- The player is **sold automatically** to the highest bidder once every other captain has backed off. A captain who can no longer pay the next bid, or whose squad is full, counts as backed off.
- If nobody has bid and every captain backs off, the player is unsold.
- The organizer can **assign the player to the highest bidder** at any time once there is a bid, without waiting for the remaining captains. The organizer can also press **Unsold** to pass on the player (any bid is discarded). There is no "close lot" action: a lot ends by that assignment, by automatic sale when everyone else has backed off, or as unsold (button, or everyone backs off with no bid).
- **Unsold players return once:** as soon as every other player in the same set is resolved, that set's unsold players go back to pending and are drawn again. Each player returns only once; if they go unsold a second time they stay unsold (organizer can still use "re-auction unsold").

## Settlement
- Closing a lot runs in a Mongo transaction: debit purse (guarded by `purse >= bid`), add to squad, write PurseLedger, record `soldTeamId`/`soldPrice` on the pool entry. No bids = unsold.

## Organizer controls
Pause/resume (bids and draws are refused while paused), re-auction unsold players (reopens a completed auction), withdraw a pending player, CSV export of the player table (formula-safe cells). Everyone signed in can watch; purses are visible only to the organizer and the team's captain.

## Not yet built
Correction workflow for a sold lot.
