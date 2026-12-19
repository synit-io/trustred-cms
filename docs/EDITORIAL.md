# Editing a TrustRed CMS site

Sign in at `/manage/login`. The available sections depend on your roles. If a section is missing, ask your site administrator to check your access. A course-only account may have no editorial permissions.

## Publish a page or post

1. Open **Inhalte** at `/manage/content/pages` or `/manage/content/posts`. Search for the existing item before creating a new one.
2. Enter a recognizable title, URL slug and summary. Check existing links before changing a published slug. Keep the public course path `/kurse` available when Courses is enabled.
3. For pages, select a block in the canvas and edit it under **Block-Details**. Use **Hoch** and **Runter** to change reading order without dragging. Review the block preview and address validation notices.
4. Save as **Entwurf** while editing. A draft can coexist with an older published version. The block preview cannot verify the final public page, permissions or external content.
5. Choose **Veröffentlicht** and **Speichern** when ready. Open the public URL in a signed-out window. Verify headings, navigation, images, forms, dates and links on a narrow screen as well as a desktop.

Other content types can take effect as soon as you save. Check the visibility options available on the specific record.

## Select content and add media

- Use the search field above a media, equipment or custom form selector. **Zurück** and **Weiter** page through matches. An existing selection may stay visible outside the matching results. Check its ID and label before saving.
- Configure forms in **Formulare** at `/manage/forms`. Check the field labels, confirmation text or redirect and notification recipients where permitted. Select the intended form in the page block. Verify published wording with synthetic data on an isolated test site.
- For a hero image, select an existing asset or choose a file and add its alternative text and caption. A pending upload replaces the selected library image when saved. Each hero keeps its own pending file while you switch or reorder blocks. **Duplizieren** starts the duplicate without the pending file. Undo cannot recover a discarded browser file.
- To show courses, use a Courses block or a direct link to the public catalogue or course detail. Check that the selected course is available to visitors. Check event times against the site's timezone.
- In **Medien** at `/manage/media`, select an image and inspect **Verwendung**. A protected reference may hide its title. Ask an authorized editor to replace that reference. Check both draft and published content, including course images and the site logo.

## Recover from a failed save

Keep the editor tab open. Copy any unsaved text to a safe location before reloading. File selections live only in that tab.

| What happened | What to do |
| --- | --- |
| A field is invalid | Correct the indicated field and submit again. Confirm the selected uploads before retrying. |
| Another editor saved first | Open **Aktuellen Stand vergleichen** in a new tab. Compare the latest record with your unsaved edits, reapply the changes you still need in the fresh tab and save there. |
| Your permission changed | Ask the administrator to confirm current access. Sign in again after preserving your work. |
| The connection failed or the save result is unclear | Check the record and media library in a separate tab before retrying. Avoid creating a second copy of an already saved record. |
| An upload appears orphaned | Ask the operator to compare the record, file and usage list. For a logged rollback failure, retain the operation's unique upload prefix for investigation. Never remove all files sharing the general `inline-` prefix. |

## Delete or restore an item

1. Check incoming links, nested pages, form submissions and related records. Replace references and verify the site before deleting. External links may be invisible to the CMS.
2. For content or forms, choose **Eintrag löschen …** and verify the title and ID. **Abbrechen** or Escape cancels. **Dauerhaft löschen** permanently removes the record. A stale record or a protected reference can stop the action.
3. For media, review the usage list first. When no blocking use remains, type `LOESCHEN` in the confirmation field and choose **Medium löschen**. If the record changed, refresh and check usage again.
4. Recheck affected public pages after removal.

Pages and posts have version histories. For an existing record, authorized staff can inspect retained versions in Payload at `/admin`. Compare before restoring and check the publication state afterward. Version history does not guarantee recovery of deleted records, other content types or missing media files. For accidental deletion, contact the operator and use the [backup and recovery instructions](DEPLOYMENT.md). Inspect the matching database and media backup in isolation before restoring anything to a live site.

## Check theme and accessibility

Under **Einstellungen** at `/manage/settings`, enter brand, focus and background colors in `#RRGGBB` format. A warning means the preview substitutes a fallback. Resolve warnings before saving. Check **Vorschau** at rest, on hover and with keyboard focus. Compare **Deaktiviert** with the enabled action.

- Use descriptive links, a logical heading order and alternative text that explains what an informative image contributes.
- At 200% zoom, verify that menus, dialogs and actions remain visible or reachable by scrolling.
- Navigate with Tab and Shift+Tab. Check focus indicators, dialog cancellation and the text of validation errors. Make sure meaning survives without color.
- Check the published page with optional consent declined, especially when using external video. Verify that essential instructions and links remain available.

See the [design guide](DESIGN_GUIDE.md) for styling guidance.
