# Derelict Game Rules Modules

This folder contains initially one but later perhaps more implementations of the Rules interface.

Rules implement various kinds of board game rules.  

Rules will read and write the BoardState object.  Rules will also reference two Players objects, and ask them to make choices.

Based on these choices made, the game will progress until one player wins.



## Die Rolling

Sometimes the rules call six sided dice to be rolled.  This Game module performs these rolls for all players.  A small number dice of dice may need to be rolled at a time. The results of dice rolls are communicated to the user via the Game UI's text log display capability.
When a set of dice are rolled together, the results should be sorted and presented in descending order.  The random number seed should be established when a new game is started, and stored in the mission file when the game is saved to ensure a deterministic continuity in the
sequence of rolls.

## Drawing Reinforcement Blips

By default, the game provides 22 blip tokens. Each blip's value indicates how many aliens it can become when revealed.

| Token | Number of tokens | Blip value |
|---|---:|---:|
| `blip_1` | 9 | 1 |
| `blip_2` | 4 | 2 |
| `blip_3` | 9 | 3 |

At the start of the game, shuffle the available blips face down into a single stack. Neither player may see the order of the stack.

When offered a reinforcement, the alien player may draw the top blip and privately examine its value before choosing an entry. The value remains hidden from the marine player until the blip is revealed.

Set aside blip tokens as they leave play, including when they are converted to aliens. When the stack runs out, shuffle all eligible blips that are out of play face down into a new stack. Blips on the board or in an entry reserve remain in play and never enter the reshuffle. If no eligible blips are available, no reinforcement can be drawn until a blip leaves play.

### Special rules

- **No blip_2s** — Before the initial shuffle, remove all four `blip_2` tokens from the game. The stack starts with nine `blip_1` and nine `blip_3` tokens. The excluded tokens never enter a replacement stack.
- **Finite aliens** — Never rebuild the stack. Once the last blip has been drawn, the alien player can draw no further reinforcements for the rest of the game, even if blips later leave play.

Both rules may apply together. In that case, the alien player has a single stack of 18 blips for the entire game.

## General Game Rules

The first player controls the marines while the second player controls the aliens and blips.  Players alternate taking turns.  

## Victory Conditions

### Default victory by elimination

A side wins when all opposing units have been destroyed and the opponent can no longer receive off-board reinforcements.

- **Aliens win** when no marines remain and no further marine reinforcements are possible.
- **Marines win** when no aliens or blips remain on the board or in any entry reserve and no further alien reinforcements are possible.

Check for elimination after resolving any action or reinforcement draw that could satisfy these conditions, including placement or discard of the drawn blip. A temporarily blocked entry does not end future reinforcements, even under [No Lurk](#no-lurk). An empty stack alone is insufficient if it can be rebuilt. With **Finite aliens**, once the last draw has been resolved, no more reinforcements can come from the stack.

### Special victory condition — Burn the objective

In a mission with an `objective_flame` token, the marines also win immediately when a flame token is placed on that cell, even if aliens or blips remain or further reinforcements are possible. This applies even on the flamer's last shot.

In these missions, the aliens win immediately if the flamer marine (`marine_flame`) is destroyed or the flamer runs out of fuel while the objective remains unburned. Resolve the flamer's final shot before checking for an alien victory.

The default victory conditions still apply to both sides.

## Rooms

A **room** is a placed segment whose type name contains `room`, such as `T_room_5x5`. A 3×3 junction, such as `T_junction_3x3`, does not count as a room for dispersed deployment. Each placement counts as a separate room, even when two rooms share the same type or touch. Only traversable cells of that segment are room spaces for deployment.

## Marine Deployment

At the start of the game the marine player receives six flamer fuel points. Complete deployment before the first marine turn. Placement costs no AP and does not deactivate a marine.

A marine on a `drop_marine_n` marker is available for deployment and belongs to squad *n* (1 through 4). A `start_marine_n` marker is a starting position for that squad only. Both markers display their squad number. Marines without a drop marker stay where the mission placed them.

### Deployment at start markers

Deploy squads with matching start markers first. The marine player chooses an available marine and an unoccupied start marker of the same number. Move the marine onto that cell facing the direction of the marker. Repeat until no matching pair remains. Occupied start markers still count when determining whether a squad has start markers.

### Dispersed deployment

Every squad with **no matching start markers** deploys this way automatically. Combine the remaining marines of these squads into one pool. The marine player goes first, then the players alternate placing one marine at a time. The player making the placement chooses the marine, any unoccupied traversable cell in a room, and any of the four facings. All marines remain under marine control.

During dispersed deployment, a room that already contains a deployed marine is unavailable, including rooms occupied during setup or deployment at start markers. Marines still waiting on drop markers do not count. This limit applies across all squads and ends when deployment is complete.

Stop when the pool is empty or no room can accept another marine. Forfeit any marines left in the pool and remove them from play. Begin the first marine turn.

## Marine Player Turn

At the start of the marine players' turn, all tokens of type overwatch, jam, guard and flame are removed from the board.
Note that removing flame tokens changes lines of sight, which may result in involuntary blip conversions.  See the section below on involuntary conversions for details.

Next, a die is rolled to determine the number of command points available to the marine player.

When a marine of specific token types marine_sword or marine_hammer is present on the board, the marine player is given the option to roll again.  If the marine player re-rolls, the result of the second roll must be used as the number of command points, even if it is lower than the initial roll.

For the rest of the marine turn, the marine player may activate marines and perform game actions with them, until the decision to pass the turn to the alien player.

## Alien Player Turn

At the start of each alien turn, the alien player draws reinforcement blips one at a time. Unless the mission specifies otherwise, the alien player draws four blips on the first turn and two on each subsequent turn, subject to availability. See [Drawing Reinforcement Blips](#drawing-reinforcement-blips) for how to draw each blip token.

Unless [No Lurk](#no-lurk) applies, the alien player assigns each drawn blip to a reserve by clicking an `entry_alien` cell with room for a blip in its reserve. Add the blip to that reserve and record the current alien turn as its arrival turn. A blocked entry can still receive reinforcements. If no reserve has room, forfeit the drawn blip and set it aside with the other blips out of play.

After all available reinforcement draws and placements have been resolved, the alien player may activate aliens or blips and perform game actions with them, until the decision to pass the turn to the marine player.

### No Lurk

When this special rule applies, no unit may lurk. Skip entry reserves and resolve each reinforcement immediately after drawing it, before drawing the next blip.

Check every `entry_alien` cell using all [blip entry restrictions](#blip-or-alien-entry-action), including the six-cell Manhattan distance check for newly drawn reinforcements. If any cell is legal, the alien player must choose one. The blip spends **1 AP** to enter that cell directly. It occupies the cell for subsequent draws and has **5 AP remaining** when activated after reinforcement placement. It cannot reveal before entry or act between draws.

If no entry is legal, discard the blip as if killed. Set it aside with the other blips out of play. This uses one reinforcement draw and grants no replacement. Continue with any remaining draws. The usual [stack rules](#drawing-reinforcement-blips) apply, so discarded blips can return in a reshuffle unless **Finite aliens** prevents it.

### Entry reserves

To create an entry, the map author places one `entry_alien` token on an empty, traversable cell. No additional staging cells or surrounding free space are required. Ignore legacy `lurk` markers when loading a mission and omit them from newly saved maps.

Each entry owns an off-board reserve keyed by the entry token's instance ID. It starts empty and can hold **up to three blips and up to three revealed aliens** at once. A blip takes one blip slot regardless of value. Units in the reserve are lurking. They occupy no board cells, do not block movement or sight, and cannot be targeted or affected by fire on the entry cell. They cannot transfer to another reserve.

Save and restore each reserve with its entry ID and each unit's identity, type, facing, activation status and, for blips, arrival turn. Loading a save must not restart the arrival-turn restriction.

### Display and selection

Show a compact fan of counters behind the entry marker, using the marker's facing to determine which side is behind it. Keep the entry cell and its occupant visible. Clicking the fan expands it into two rows of up to three selectable counters each, one for blips and one for aliens. Keep the expanded rows inside the visible area, even at a map edge. The fan is a display overlay only. It never changes the board coordinates or blocks selection of nearby cells.

Show blip values only to the alien player. Indicate which counters have already activated and allow the player to select any eligible counter individually. Clicking an entry during reinforcement placement adds the drawn blip to its reserve. With [No Lurk](#no-lurk), hide the reserve display and allow clicks only on legal entry cells for immediate placement.

## Activation

**Pass (P)** always ends the current turn. During free orientation, including dispersed deployment and reserve conversion, **Confirm Facing (N)** takes the place of **Activate Ally**. Confirming a facing costs no AP and resumes play without ending the turn.

The current player may activate an eligible unit they control or pass the turn. Select a unit on the board by its cell. The alien player may also select a lurking unit from an [entry reserve](#entry-reserves). Track activation and deactivation individually for each lurking unit. Deactivating one never deactivates its reserve mates or the occupant of the entry cell.

On the board, alien or blip tokens with a 'deactivated' token in the same cell may not be activated.  Marines with a deactivated token may be activated if the marine player has more than one command point remaining.

If the current player has no eligible units and neither side has met a [victory condition](#victory-conditions), the current player must pass.

## Game Actions

Each unit type starts its activation with a certain number of action points (AP) as listed in the following table:

| Unit                              | Action Points (AP) |
|-----------------------------------|--------------------|
| Marine with no deactivated token  | 4                  |
| Marine with deactivated token     | 0                  |
| Alien                             | 6                  |
| Blip                              | 6 (5 remaining on the turn it enters under [No Lurk](#no-lurk)) |

The following table lists all the different actions (choices) that are available, and a columns for each of the kind of units that can be activated.  The column of each unit type contains the action point (AP) cost to perform the action in the first column:

| Action        | 	Marines   | 	Aliens	 | Blips   | Notes |
|---------------|-------------|------------|---------|-------|
| activate ally | 0           | 0         | 0        |  Generally first action in a turn when no unit has yet been activated. When a unit has been activated, activating the next unit forfeits all remaining action points of the current unit.     |
| shoot bolter  | 1 or 0      | -         | -        |  Cost for marines is 0 when performed immediately following a move or turn action; else 1. |
| reload cannon | 4           | -         | -        | Once per cannon marine per game. Restores ammunition to 10. |
| shoot cannon  | 1 or 0      | -         | -        |  Cost for marines is 0 when performed immediately following a move or turn action; else 1. |
| shoot flamer  | 2           | -         | -        |       |
| assault       | 1           | 1         | -        |       |
| entry         | -           | 1         | 1        | For a [lurking alien or blip](#blip-or-alien-entry-action) or a newly drawn blip under [No Lurk](#no-lurk). |
| move forward  | 1           | 1         | 1        |  Moves one cell forward, forward-left or forward-right.     |
| move backward | 2           | 2         | 1        |  Moves one cell backward, backward-left or backward-right.     |
| move sideways | -           | 1         | 1        |       |
| door open     | 1           | 1         | 1        |       |
| door close    | 1           | 1         | 1        |       |
| turn left	    | 1           | 1 or 0    | 0        | Cost for aliens is 0 when performed immediately following a move or turn action; else 1. |
| turn right    | 1           | 1 or 0    | 0        | Cost for aliens is 0 when performed immediately following a move or turn action; else 1. |
| unjam         | 1           | -         | -        |       |
| overwatch     | 2           | -         | -        |       |
| guard	        | 2           | -         | -        |       |
| command       | 0           | -         | -        | Transfers a command point to the activated marine's AP. |
| reveal        | -           | -         | 6        | Voluntary conversion to alien(s). |
| pass turn     | 0           | 0         | 0        | Concludes the active player's turn.      |

This rules module should make the process of choosing actions for players as simple as possible.  That means that this rules module should examine the boardState and provide an explicit list of possible legal choices
to players whenever possible.  So above, the Rules should search the board for cells with marines and provide these cells as an explicit list to the player to choose.
The rules should then avait the player to make a choice.  If the player chooses to move or turn a marine, this action should be carried out by mutating the board state, and if necessary, a change should be signaled to the Game module so that the board may be redrawn.
When choices are offered to players, the choices should be provided with information such as cell coordinates, choice type identifiers ("move forward", "turn left") and so on.

If a player chooses to activate a different unit while one is already active, mark the formerly active unit as deactivated. In a reserve this marker belongs to the individual unit. Elsewhere, place the marker in its cell.  When a player selects "pass", all deactivation markers, including those on individual lurking units, are cleared, allowing those units to be activated again on subsequent turns.

## Command Action

The command action is available to activated marines as long as the marine player has at least one command point remaining.  When this action is chosen, the number of command points is decremented, and the number of AP remaining for the activated marine is incremented.

When a marine with a "deactivated" token in their cell performs a move action (by prior conversion of a command point), the deactivated token is also moved to the new cell.
When a marine with a "deactivated" token in their cell takes any action other than "unjam" (by prior conversion of a command point), any "guard" or "overwatch" tokens are removed from their cell.

## Movement Actions

A lurking unit cannot use ordinary movement to leave its reserve. See [Blip or Alien Entry Action](#blip-or-alien-entry-action).

An activated unit may choose to move one cell forward (in the direction the token is facing), move one cell diagonally forward, move one cell backward, or move one cell diagonally backward (each subject to the appropriate AP cost) assuming the destination cell is a corridor and does not contain a closed door, marine, alien, or blip.  AP costs for movement are listed in the table above. Aliens or blips are also allowed to move sideways.  Units may also turn left or right.

A unit in a cell without a flame token may not choose to move into a cell with a flame token.  A unit in a cell with a flame token may attempt to move into a neighboring cell with a flame token, but in this case must roll a die, and they are destroyed on a roll of 2 or higher.

## Line of Sight

Line of sight between two cells exists when every cell touched by the Bresenham line
algorithm between them is free of obstructions. A cell is obstructed if it is not a
corridor cell or contains a blocking token such as a closed door, marine, alien or
blip. When the line steps diagonally between two cells, at least one of the two
adjacent off-diagonal cells must also be unobstructed; otherwise line of sight is
blocked. The check is performed in both directions and line of sight exists only
if both paths are unobstructed.

The start and end cell of a line of sight check may have flame tokens and these do not obstruct the line of sight,
but flame tokens in any cell inbetween these two cells do count as obstructing the line of sight.

## Marine Field of View

Marines can only see within a 90-degree arc centered on their facing direction.
Cells outside this field of view are never considered visible to the marine,
even if unobstructed.

## Cells visible to a Marine

A cell is said to be visible to a marine if it is both within the field of view of the 
marine and there is a line of sight between the cell and the marine.

## Measuring distances

Some weapons have ranges for which distances must be measured.  Distances are measured by counting horizontal, vertical or diagonal steps on the board as an equal unit of distance.
This means that the 12 unit range of certain weapons includes a 25x25 square of cells centered on the marine.  We use this convention since diagonal movement is allowed for the 
same AP point cost as horizontal and vertical movement.

## Blip Movement Restriction

Blips may not move into any cell that has line of sight to a cell containing a
marine. This uses the marine's field of view and line-of-sight rules above.
Blips also cannot move into any of the eight cells directly adjacent to a
marine, regardless of visibility. The rules filter available blip movement
options to enforce these restrictions.

## Voluntary Conversion of Blips

The player controlling aliens and blips may decide to reveal an activated blip, which costs the entire 6 AP budget of the blip.  
Blips are represented using "blip_1", "blip_2" or "blip_3" tokens.  The regular "blip_1" token transforms into a single alien, "blip_2" transforms into two aliens, and "blip_3" transforms into three aliens.

**Conversion while lurking.** A lurking blip may voluntarily reveal for 6 AP even when its entry is blocked. Place the revealed aliens in the same reserve. Never look for adjacent cells or place the aliens on the map during this conversion. Each alien may be oriented independently.

Before spending AP or revealing the blip, check how many aliens fit under both the three-alien limit for this reserve and the overall limit of 22 revealed aliens in play, including reserves. If fewer fit than the blip's value, privately show the alien player how many would be placed and how many would be forfeited. Offer two choices.

- **Confirm** — Spend 6 AP, remove the blip from play, add as many of the new aliens as fit and forfeit only the excess. Existing aliens remain in the reserve.
- **Cancel** — Keep the blip unrevealed in its reserve, spend no AP and leave all units unchanged.

If all aliens fit, resolve the conversion normally within the reserve. A converted blip goes into the out-of-play pool. For example, with two aliens already lurking at this entry and room under the global limit, revealing a `blip_3` adds one alien and forfeits two if the player confirms.

**Conversion after entry.** The first alien is placed on the cell that the blip was occupying.  The one or two additional aliens when available may be placed by the alien player in any empty cell adjacent to first alien that is not visible to any marine.
If there are insufficient cells meeting this condition for placement, the additional aliens that cannot be placed are forfeited. Aliens are also forfeited if placing them would increase the total number of revealed aliens on the board and in all reserves above 22.

When a player choses the reveal action for a blip, the first alien is immediately converted.
If there is a second aliens to be placed, the adjacent cells meeting the above placement condition are determined, and if there is at least one, they are offered to the player as "deploy" actions with the apropriate cell as a parameter, similar to how a move action would be offered.  An alien is placed in the chosen cell.
If there is a third alien to be placed, the adjacent cells meeting the above placement condition are again determined, and if there is at least one, they are again offered to the player as "place" actions, and again an alien is placed in the chosen cell.

Immediately after each alien is placed in this way, the alien player may turn that alien left or right any number of times at no AP cost before proceeding, allowing each deployed alien to be oriented as desired.
As long as there are remaining aliens to place and at least one eligible cell, the alien player must deploy another alien.
After the last placement, select an eligible ally directly or choose **Confirm Facing (N)** to return to normal activation choices.

## Involuntary Conversion of Blips

Lurking blips are outside marine visibility and cannot be involuntarily converted. Neither ordinary blip movement nor [entry](#blip-or-alien-entry-action) may deliberately place a blip in a cell visible to a marine. Check visibility before offering entry. A blip cannot enter a visible cell by agreeing to reveal there.

Once a blip has entered play, it may become visible on either player's turn when a marine moves or turns, or when an obstruction disappears. Apply the following checks on both turns.

* When any blocked cell becomes unblocked for the purpose of visibility due to:
  - A unit vacating the cell through movement.
  - A blip, marine, or alien getting removed from play (e.g. due to being shot or assaulted).
  - A door opening.
the set of marines M who can see this cell must be determined.  Then, the set of blips B with a line of sight to this cell must also be determined.  Finally, each marine in M must check if it has visibility to each blip in B.  If this test passes for any blip, the blip experiences an involuntary reveal and must immediately be converted to alien(s).
* When any marine moves or turns left or right, it must also check visibility to each blip on the board.  If this test passes for any blip, the blip experiences an involuntary reveal and must immediately be converted to alien(s).

As with voluntary conversions, the regular "blip_1" token transforms into a single alien, "blip_2" transforms into two aliens, and "blip_3" transforms into three aliens.
First, the blip is immediately replaced with an alien.  If the blip's cell had a deactivated token, this token stays in place to mark the placed alien as also being deactivated.
Immediately after the alien is placed, the alien player may turn that alien left or right any number of times at no AP cost before proceeding, allowing the deployed alien to be oriented as desired.
The additional one or two aliens may be placed in any empty cell adjacent to the first alien.  (Whether or not they can be seen by any marine is irrelevant here.)  The cell to place them in is chosen by the marine player irrespective of which player's turn the involuntary reveal happens in.
If the first alien placed received a deactivated token, the additional placed aliens also receive a deactivated token.  Each time the marine player choses a cell to place an additional alien, the alien player may turn that alien left or right any number of times at no AP cost before proceeding, 
allowing each deployed alien to be oriented as desired.  Use **Confirm Facing (N)** to finish orientation when no further aliens can be placed.
If there are insufficient cells meeting this condition for placement, the additional aliens that cannot be placed are forfeited. Aliens are also forfeited if placing them would increase the total number of revealed aliens on the board and in all reserves above 22.

When the involuntary reveal(s) are complete, the game continues from where it left off.

## Blip or Alien Entry Action

An activated blip or alien may spend **1 AP** to enter from its reserve onto the cell containing that reserve's `entry_alien` token. This is the only way a lurking unit can enter the map. Entry is a distinct action. It does not require a clear path or grant movement bonuses. If the destination is blocked, do not offer entry. Never substitute another entry for a unit in a reserve. Under [No Lurk](#no-lurk), a newly drawn blip instead checks all entries before activation.

**Both blips and revealed aliens.** Entry is blocked if the destination contains a flame token, a closed door, a marine, a blip or an alien. Check the destination each time entry is considered.

**Blips only.** In addition to the shared blockers, apply the following checks at the entry cell.

- On every turn, forbid entry if any marine can see the entry cell under [Cells visible to a Marine](#cells-visible-to-a-marine), or if a marine occupies any of its eight adjacent cells. Adjacency includes diagonals and applies regardless of facing or visibility.
- Only during the alien turn in which this reinforcement was drawn, forbid entry if any marine is within six cells of the entry cell by Manhattan distance (`|Δx| + |Δy| ≤ 6`). Count through obstacles and ignore facing. Starting with the next alien turn, omit only this check. There is no automatic one-turn delay.

**Revealed aliens.** Marine proximity, adjacency and visibility do not prevent an alien from entering an otherwise clear entry cell. An alien entering in sight of a marine on overwatch is subject to the usual [overwatch rules](#automatic-shooting-on-overwatch).

For entry from a reserve, deduct 1 AP, remove only the selected unit from the reserve and place it on the entry cell. All other units remain in the reserve. A surviving alien continues its activation using the actions available to aliens. Blips have at most 5 AP left after entry, too few to reveal voluntarily during that activation. They may then use their remaining AP to perform any other action available to blips. The reason this applies to aliens too is that lurking blips may have been voluntarily converted to aliens.

## Guard Action

An activated marine can perform the guard action to spend 2 AP to get a guard token; 
if the marine had an overwatch token, this is removed.
After placing the guard token in the marine's cell, the marine's activation automatically ends, all its remaining ap are lost, and it receives a deactivated token.
After performing the guard action, the marine player may either activate a different marine available for activation or pass. 
All guard tokens are removed at start of marine turn.

## Assault Action

The assault action is offered to an activated alien when the cell directly in front contains a marine, open door, or closed door.
The assault action is offered to an activated marine when the cell directly in front contains an alien, open door, or closed door.
The token performing the assault action will be refered to as the attacker, while the token being targeted will be referred to as the defender.
Blips cannot take part in assault actions either as attaker or defender since they would have been revealed and converted into aliens due to the conversion rules above.
The assault action costs 1 ap, and the action is only offered when ap is available.

A marine targeted by a close assault action immediately loses the overwatch token if present.

When a marine of the specific token type marine_chain attacks a door, the door token is removed from the board, and the assault action is concluded.
Otherwise, dice must be rolled to decide the outcome of the assault action.  Whether attacking or defending, the number of dice we roll for a token depends on its type:

| Token   | Nr. of Dice to Roll |
|---------|---------------------|
| Marine  | 1                   |
| Alien   | 3                   |
| Door    | 0                   |

When attacking a door, this base number of die are rolled for the attacker.  If there is at least one 6 among the results, the door token is removed from the board. Either way, the assault action is concluded.

When the assault happens between a marine and an alien, we need to deal with further modifiers:

When a marine is facing directly toward an alien, whether as attacker or defender, we modify the above base die counts if the marine is one of the following types:  

| Token           | Modifier                |
|-----------------|-------------------------|
| marine_hammer   | -1 alien dice to roll   |
| marine_claws    | +1 marine dice to roll  |

The rules module rolls the possibly modified number of dice for the attacker and then for the defender.
When a marine is facing directly toward an alien, whether as attacker or defender, we modify each of the marine die results if the marine is one of the following types:

| Token           | Modifier                   |
|-----------------|----------------------------|
| marine_hammer   | +2 to marine dice results  |
| marine_claws    | +1 to marine dice results  |
| marine_sword    | +1 to marine dice results  |

If one side has rolled a higher result on any of its dice than the highest result of the other side, then this side is the winner.
If both sides have the same highest die roll desult, then the assault is tied.

**Parry** is exclusive to the sword wielded by `marine_sword`. If the sergeant faces the alien directly and loses or ties the assault, the marine player may reroll the highest alien die once or accept the result. This applies whether the sergeant attacks or defends.
Before each reroll choice, show the current highest modified scores and the outcome if the dice stand. Log acceptance or record the replacement roll and the updated dice. Re-evaluate the outcome before offering any further reroll.

**Guard** applies independently of Parry. After resolving any Parry choice, if a marine with a guard token in its cell faces the alien directly and still loses or ties, the marine player may reroll all marine dice once or accept the result.
After a potential re-roll the win or tie situation is re-evaluated, and now the results are final:

If the attacker wins, the defender is removed from he board, including any guard, overwatch, or jam tokens in their cell.
If a defenderfacing directly toward the attacker wins, the attacker is removed from the board, including any guard, overwatch, or jam tokens in their cell.
If a defender with any other facing wins or ties, the choice to turn to face the attacker is offered to the defender player.
In any other case, nothing else happens. With this the assault action is concluded, and the assaulting player is offered to choose from any of its usual actions that come in question with its remaining ap budget.

## Shoot Action

Only Marines with ranged weapons may perform a shoot action.
There are three ranged weapons in the game: bolter, cannon, and flamer.  The below table shows which ranged weapon each kind of marine is equipped with:

| Token           | Ranged Weapon |
|-----------------|---------------|
| marine          | bolter        |
| marine_chain    | bolter        |
| marine_sword    | bolter        |
| marine_axe      | bolter        |
| marine_flame    | flamer        |
| marine_cannon   | cannon        |
| marine_hammer   | none          |
| marine_claws    | none          |

The AP costs for shooting a bolter or cannon is 0 when performed immediately following a move or turn action, otherwise it is 1.
The AP cost for shooting a flamer is 2 AP.  A shoot action with the flamer can only be taken if the marine player has at least one flamer fuel point remaining, which is decremented with each shot.

## Resolving Bolter and Cannon Shots

Bolter or Cannon shots may target aliens or closed doors in cells that are visible to the marine. 
To determine if the shot hits and destroys the target, a number of dice must be rolled and success determined depending on the weapon as shown in the following table: 

Weapon | Number of Dice Rolled | success on first shot  | success on subsequent shots |
|------|-----------------------|------------------------|-----------------------------|
Bolter | 2                     | 6+                     | 5+                          |
Cannon | 3                     | 5+                     | 4+                          |

For example, a marine with a bolter will roll two dice, and will successfully destroy the target (alien or door removed) if either die lands on a 6.
Sustained fire bonus: When a marine with a bolter or cannon repeats the shoot action to immediately shoot again at the same target, the success condition from the subsequent shot column is used.

On success, the targeted door or alien token is removed from the board.

## Cannon ammunition, reload and overheating

Each `marine_cannon` starts with 10 shots. Every shot spends one round, including misses, free shots after movement or turning, and automatic shots on overwatch. At zero rounds the marine leaves overwatch and cannot shoot or enter overwatch until reloaded.

Once per game, each cannon marine may spend **4 AP** to reload. Set that cannon's ammunition to 10, discarding any remaining rounds. Reloading interrupts sustained fire. The status bar shows each surviving cannon's ammunition and adds **(reloaded)** once that marine has used the reload. Save both values with the marine.

Only after reloading, **three identical dice** on any shot cause the cannon to overheat and explode, even on a miss or during overwatch. Resolve the shot first. Kill the gunner automatically, then roll one die separately for each other surviving marine or alien on the gunner's board section. A roll of **4 or higher** kills that unit. Blips, doors, and units on other sections are unaffected by the blast. A marine killed in the blast cannot fire a pending overwatch shot.


## Resolving Flamer Shots

Flamers target any visible cell no further away than 12 cells which is not a wall or contains a closed door token.  
On the segment that contains the targeted cell, all non-wall cells that do not contain a closed door token receive a flame token.  
A roll of a single die is made for each marine, blip and alien on any of these cells that have just received a flame token.
On a result of two or more, the marine, blip or alien is removed from the board, including any guard, overwatch, or jam tokens in their cell.

All flame tokens are removed from the board at the start of the marine players' turn.

## Overwatch Action

An activated marine with a bolter or a loaded cannon can perform the overwatch action by spending 2 AP to get an overwatch token.
If the marine had a guard token, this is removed. 
After placing the overwatch token in the marine's cell, the marine's activation automatically ends, all its remaining ap are lost, and it receives a deactivated token. 
After performing the overwatch action, the marine player may either activate a different marine available for activation or pass. All overwatch tokens are removed at start of the marine players' turn.

## Automatic Shooting on Overwatch

If an alien performs an action and remains in a cell within a range of 12 squares and visible to any marine on overwatch, that marine automatically shoots at the alien at no AP cost. 

If multiple marines on overwatch are able to take a shot at the same alien, they must all resolve the shot, even if the alien has been killed by a prior shot.  This is to take possible jamming and ammo depletion rules into account.
See the Resolving Bolter and Cannon Shots section on how to resolve shots.
The sustained fire bonus in this section applies to a marine on overwatch that takes a second or subsequent shot at the same alien. 
When shooting a bolter in overwatch, if the two dice rolled show identical results, the overwatch token of the marine is removed and replaced with a jam token.  
When this occurs, and the marine player still has at least one command point remaining, the marine player immediately receives the option to unjam the weapon at the cost of one command point.  This happens via modal dialog prompt similar to a reroll prompt.
When the marine player chooses to unjam, the jam token is replaced with an overwatch token.




## TODO: Add more rules on the following topics in the future

- TODO: marines that saw an alien action via line of sight can also perform one action in the alien turn using command points after every alien action.







