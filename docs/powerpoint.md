# Add it to PowerPoint

Your server makes the plug-in file for you. Download it from `https://your-domain/manifest.xml`. The file only tells
PowerPoint where your server is, so it holds no secrets and the same file works for everyone.

## Mac

1. In Finder, press Cmd+Shift+G and go to
   `~/Library/Containers/com.microsoft.Powerpoint/Data/Documents/wef`. If there is no `wef` folder, create it.
2. Copy the manifest into it.
3. Restart PowerPoint, then choose **Home > Add-ins > Q&A**.

Or, with the project downloaded and [Node.js](https://nodejs.org) 24 or later: `scripts/install-mac.sh https://your-domain`

## Windows

Not tested with this plug-in yet. These are
[Microsoft's steps](https://learn.microsoft.com/en-us/office/dev/add-ins/testing/create-a-network-shared-folder-catalog-for-task-pane-and-content-add-ins),
which Microsoft intends for testing and not for a wide rollout:

1. Make a folder, right-click it, and choose **Properties > Sharing > Share**. Note the network path it shows.
2. Copy the manifest into the folder.
3. In PowerPoint, open **File > Options > Trust Center > Trust Center Settings > Trusted Add-in Catalogs**.
4. Paste the network path into **Catalog Url**, choose **Add catalog**, tick **Show in Menu**, then OK. Restart PowerPoint.
5. Choose **Home > Add-ins > Advanced**, then **SHARED FOLDER**, pick Q&A, and choose **Add**.

## PowerPoint on the web

Not tested with this plug-in yet. From
[Microsoft's steps](https://learn.microsoft.com/en-us/office/dev/add-ins/testing/sideload-office-add-ins-for-testing):
open a presentation, choose **Home > Add-ins > More Settings > Upload My Add-in**, then pick the manifest.

## Everyone in your organisation

A Microsoft 365 administrator can deploy the manifest from the Microsoft 365 admin center, under **Settings > Integrated
apps**, to Windows, Mac and the web. See Microsoft's guide to
[deploying add-ins](https://learn.microsoft.com/en-us/microsoft-365/admin/manage/office-addins). This is the best choice
for more than a few presenters, and the only one if your organisation blocks adding plug-ins yourself.

## First use

1. Choose **Home > Add-ins > Q&A**. A block appears on the slide.
2. Enter your creator key. It stays on that computer and is never saved in the presentation, so sharing the file does not
   share your key.
3. Choose what goes on the slide. The [user guide](user-guide.md) takes it from there.

## Changing the server's address

PowerPoint identifies the plug-in by an ID made from your server's address. If you move to a new address, blocks in existing
presentations still look for the old ID. To keep them working, set `ADDIN_ID` on the new server to the `<Id>` in the old
manifest, then replace the manifest everywhere.

## Problems

| What you see | Try |
| --- | --- |
| Q&A is not in the menu | Restart PowerPoint fully. On a Mac, check that the file is in the `wef` folder |
| The block shows an error or stays blank | Open `https://your-domain/plugin.html` in a browser on that computer. It must load without a certificate warning |
| "That creator key was not recognised." | Check for missing characters. Enter only the key, without the `name:` part |
| A question does not open in the slide show | Check that the session is live, then click the slide once. You can also open it by hand from the presenter phone |
