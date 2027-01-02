# Derelict Game Module

## Initialization

The Game Module starts when the user is sent or navigates to a game.html page.
The Game Module is responsible for the UI, page layout and rendering in the game mode.
The Game Module interacts with the following other modules: 
	The BoardState to get/set the state of the board, if necessary.
	The Renderer to render the BoardState.
	Two objects implementing the Player interface (may be human or computer controlled)
	An object implementing the Rules interface, that implements the board game's rules.
	
At startup, the user is presented with the "New Game" modal dialog with the following fields:
1. A list box showing the available server side mission files (the contents of Derelict/public/missions)
        The game.html URL parameters are inspected.  Using parameters, it is possible to pre-select a specific server side mission file to start. In this case the appropriate item in the list box is highlighted.
        There is also a text prompt: "Drag and Drop a savegame file here to load it!" Dropping a legal savegame file will gray the mission selection and display the name of the savegame file about to be loaded. Savegames are mission files with an optional `rules` section that records state such as the current turn and active player.

3. A pair of radio buttons to choose "Single Player" or "Two Player" game.
	We can either have hot seat (2 human) multiplayer or human vs computer controlled enemies. 
	We do this even if this is a savegame, in case second human player is not available and we want to transition to single player.
	Based on this the two player abstractions are instanced.

4. We also choose a game ruleset, for now we will only have a single default "Derelict" Rules module to pick from a list box.

5. The dialog has an OK button that can be pressed to start the game.

When this button is pressed the "New Game" dialog is dismissed and the following things happen:

1. The BoardState is loaded from the file. 
2. The Rules object is instanced. 
3. The two Player objects are instanced.  The first player is always a Human player, the second player is Human or Computer.
   The first player always controls "marine" tokens while the second player controls "alien" or any of the three blip tokens (`blip_1`, `blip_2`, `blip_3`).
4. rules.validate(boardState) is called to check if the boardState is a legitimate starting point for the rules. If this fails, an error message is displayed, and when that is dismissed, we return to a "new game" dialog.

## UI 

The UI of the game page is as follows:

* Horizontal bar at the top saying "Derelict Game", just like we have in Editor.
* Horizontal Button Bar with buttons: "New Game", "Save Game", "Editor", same style like we have in Editor.
	* The "New Game" button that when pressed, after modal confirmation dialog that gives a chance to cance, start a new game returns us to a "new game" dialog as above.
    * The "Save Game" button saves the BoardState and current Rules state (e.g. turn and active player) to a mission file that gets downloaded to the user's computer.
	* The "Editor" button, that when pressed, after modal confirmation dialog that gives a chance to cancel, forwards to index.html which is the editor page. 		
* The play area viewport that uses the Renderer to display the boardState.
* A horizontal scrollable text log area under the viewport.  This log supports printing colored text to it.
* A vertical bar to the right of the play area viewport that is horizontally divided into two regions:
    * A top region showing buttons including:
    * The "Move" button 
    * The "Turn Left" button
    * The "Turn Right" button
    * The "Manipulate" button
    * The "Assault" button
    * The "Shoot / Clear Jam" button
    * The "Activate Ally" button
    * The "Overwatch" button
    * The "Guard" button
    * The "Pass" button (always shown last)
* A status region showing information like: (We will describe how to populate this later)
    * "Turn: n"
    * "Active player: n"
    * "Command points: n"
    * "Activated Unit Name: xyz"
    * "Activated Unit Role: xyz"
    * "AP remaining: n"
    * "Cannon Ammo: n" appears for each surviving cannon marine on both turns. Include coordinates for multiple cannons and append "(reloaded)" after the one reload.
    * "Flamer fuel remaining: n" appears during the marine turn while any flamer marine remains in play, even with zero fuel or AP.
	
## Control FLow

Once the initial boardState is rendered, we call rules.runGame(player1, player2)
This is an async function which will go on for a long time because it will block on all sorts of Promises.  When it returns, we return to the new game dialog.
The Rules:runGame() will call the players to make choices.  The single-player UI shows the computer's actions at the selected Alien speed (Normal, Slow, Fast or Instant). It highlights the action cell, then shows each overwatch shot and its result separately. Hotseat and headless games have no playback delays.
The human player will of course need to use the UI the GameModule provides to make decisions.  Therefore, when the human player
is inevitably called on to make a choice, we are unblocked.  This happens by the human player calling a game API this Game module provides.
This API provides functions, for example: 

* letUserSelect(Options[]):Promise<Option> - prompts the user to click one of multiple permissible options.  An Option will include information like: 
	- the type of option, e.g. MOVE or TURN
	- a sub-type like LEFT or RIGHT
	- an action point (AP) cost integer that can be displayed to the user
	- optionally the CELL coordinates where to draw a clickable sprite overlay over the board at the provided cell coordinates 
* messageBox(string):Boolean - modal message box allowing a yes or no boolean reply.

## Specific Options 

The Rules are able to pass us the following types of Options.  CELL means to pass the cell coordinate (e.g. for shoot target or move destination).  If there are multiple cells that can be moved to, each is passed as a distinct option.
By default all cells that have been referenced in at least one options get overlaid with a certain color rectangular outline and may be selected.
Because some cells might be related to more than one option (e.g. an enemy in a cell may be both assaulted or shot) we need to prioritize actions.  The below table is in priority order.  
This means that shoot takes precedence over assault so in the previous case the enemy would get a shoot highlight by default, and a click would lead to a shoot option being chosen.

The reason we have buttons is twofold: First, some Options do not have a cell associated, so there is no cell to click to select them.  They are selected simply by a button press.
Second, when cells have multiple actions associated like in the above example, pressing a button first will disambiguate, and remove all cell highlights save for the ones associated with the button's associated option.  This makes
the button act as an action filter.  The filtering can be disabled by clicking the button again, which is visually indicated by such a button remaining darkened until a cell is clicked or the button is clicked again.
A keyboard key accelerator listed in the Key column has the same effect as clicking or tapping the button.


| Option        | 	Button   | 	Key	 | Cell Choice     |  Cell Highlight | Notes |
|---------------|------------|-------|-----------------|-----------------|-------|
| done | Confirm Facing | n | none | none | Replaces Activate Ally during free orientation. Pass stays disabled. |
| activate CELL | activate 	 | n	 | available ally  | purple          | |
| shoot CELL    | shoot  	 | s	 | visible enemy   | orange          | all visible cells when button clicked; ap cost might be free; ammo availability for flamer and cannon; may disable on jam; button may name after weapon |
| move CELL     | move	     | m	 | legal move cell | green           | marines: fw+back, aliens and blips all 4 dirs. aliens and blips move ap might be free after turn action |
| door CELL     | manipulate | e	 | adjacent door   | blue            | |	
| assault CELL  | assault    | a	 | adjacent enemy  | red             | |
| turn left	    | turn left  | l	 | none	           | none            | ap cost might be 0 after move action |
| turn right    | turn right | r	 | none	           | none            | ap cost might be 0 after move action |
| unjam         | clear jam	 | u	 | none		       | none            | on jam token; this could be rename of shoot button rather than distinct weapon |
| reload | Reload | t | none | none | Show when the active cannon marine has 4 AP and has not reloaded yet. |
| overwatch     | overwatch  | o	 | none	           | none            | ends activation	|
| guard	        | guard	     | g	 | none	           | none            | ends activation 	|
| command       | command    | c     | none            |                 | converts command point |
| reveal        | reveal     | v	 | none	           | none            | ends activation 	|
| deploy        | deploy     | d	 | see rules       | none            | 	|
| pass	        | pass	     | p	 | none	           | none            | ends the current turn |

When a highlighted cell is hovered over (or tapped on a touch device) will show the AP cost of the action in the status region.  Tap devices may need an additional confirm button to tap.
When the AP cost of a button is zero, the button could perhaps get an additional green highlight.

Buttons that end activation should have a message to this effect on hover in the status region.


If during such a UI callback the user takes an action like pressing the New Game button and and confirms, the runGame() function is returned to and aborted via error message or exception before proceeding.

The game proceeds with the the players taking turns and getting a chance to make decisions until some victory condition in the rules is achieved.  At that point victory is declared and runGame() exits. 

## Reinforcement controls

During draws the alien player sees the value and the remaining draw count in the sidebar. Click a highlighted entry to assign the blip. With No Lurk, only legal destinations are highlighted and placement costs 1 AP.

Click a fan to inspect its reserve. If every nearby cell is in use, the count appears in a corner of the entry instead. The two rows distinguish blips from revealed aliens. Crossed-out counters have already activated. Select an eligible counter, then click the highlighted entry cell or **Enter · 1 AP**. A lurking blip can instead use **Reveal**. If some aliens will be forfeited, confirm the loss or cancel. Set each alien's facing with the turn controls and **Confirm Facing (N)**.

On a shared screen, only the alien player should view the alien turn. Blip values are hidden on the marine turn and omitted from the shared game log. Save files contain the stack order and private values in plain text.

## Selection and rerolls

Keep a white border around the active counter even at zero AP, including after spending an AP granted by a command point. During free orientation the border identifies the counter being turned.

Reroll dialogs show the current command point roll or the modified assault scores and the outcome without a reroll. The shared log identifies each action, including repeated close assaults, and reports AP costs and remaining AP. Blip values stay private until reveal. The shared log records the choice and any replacement dice.
