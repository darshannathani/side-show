<p align="center">
  <img src="assets/banner.png" alt="side-show: the hand-drawn sketch of the panel next to the working mod in Claude Code" width="100%">
</p>

# side-show

A mod for [Claude Code](https://claude.com/claude-code) that remembers tables, checklists and text from your session in a panel beside the chat. Each change is kept as a new version, and every line shows which version last changed it.

## See it work

<table>
  <tr>
    <td align="center">
      <b>Remember a table, then change it with an ordinary prompt</b><br><br>
      <img src="assets/save-and-update.png" alt="Left: a sales table saved as version 1. Right: a profit column added, saved as version 2">
    </td>
  </tr>
  <tr>
    <td align="center">
      <b>Keep commands and checklists beside the chat</b><br><br>
      <img src="assets/commands-and-checklists.png" alt="A Mac command and a 3-point checklist saved in the side panel">
    </td>
  </tr>
  <tr>
    <td align="center">
      <b>Click a circle to fold or open an earlier version</b><br><br>
      <img src="assets/version-history.png" alt="Left: version 1 folded to one line. Right: version 1 open above version 2">
    </td>
  </tr>
</table>

## Install

A mod that Claude writes in a chat only loads in that chat. Install it once for your user account and it loads in every new session, in the terminal and in the desktop app.

### From GitHub

In a terminal session of Claude Code:

```
/plugin install side-show --marketplace darshannathani/side-show
```

Choose the user scope when asked.

### From a folder on your computer

1. Put this folder somewhere permanent, such as `side-show` in your user folder. Claude Code reads the mod from there, so don't move or delete it afterwards.
2. Add the folder as a marketplace. In PowerShell:

   ```powershell
   claude plugin marketplace add "$env:USERPROFILE\side-show"
   ```

3. Install the mod for all your sessions:

   ```powershell
   claude plugin install side-show@side-show-mods --scope user
   ```

4. Start a new session and type `/ss`. The panel should open.

Sessions that were already open need a restart. Each session has its own remembered items, so a new one starts with an empty panel.

### Uninstall

```powershell
claude plugin uninstall side-show@side-show-mods
claude plugin marketplace remove side-show-mods
```

## Use

Type `/ss` followed by what you want, in plain words:

| Type this | What happens |
|---|---|
| `/ss remember the table you created` | Saves it as a new item |
| `/ss update the table by adding a row for the login fix` | Saves a new version |
| `/ss check #2 and #3 in the checklist` | Saves a new version with those items checked |
| `/ss forget the table` | Removes the item |
| `/ss`, `ss show` or `show side show` | Opens the panel |

Once something is saved, ordinary prompts can update it too, without `/ss`:

```
put #2 and #3 as solved after completing
```

## The panel

- **Circle:** click it to open or fold that version. The latest version starts open, and earlier ones stay in the timeline as one folded line each.
- **Colored bar:** the `v1` or `v2` beside a line is the version that last changed it.
- **Go to that prompt:** jumps to the prompt behind that version, or shows it with Claude's reply in the panel if the chat can't be scrolled. Click again to close it.
- **Show removed:** adds the lines that version removed, struck through.
- **Copy as Markdown:** copies that version's original Markdown.
- **Restore:** brings an earlier version back as a new one, so nothing is lost.

## Good to know

- Items belong to the session they were saved in. Each keeps its latest 50 versions.
- Items are stored in the session's transcript, so don't save passwords or keys.
- Claude updates the panel without asking permission each time. The mod doesn't edit your files.
- While items are saved, a short list of them is added to each prompt so Claude knows what it can update.

## Develop

```
claude --plugin-dir <path to this folder>
claude plugin validate <path to this folder>
claude plugin test <path to this folder>
```
