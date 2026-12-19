# Troubleshooting the CMS

Start with the exact time, commit and image digest and affected workflow. Keep
private notes, addresses, tokens, credentials and payment details out of logs
and shared reports. Use an internal reference when escalating.

| Symptom | Check and recover | Verify or escalate |
| --- | --- | --- |
| Login rejected or throttled | Check origin and role. Wait through the displayed retry window. Use password recovery for a forgotten password | Verify the permitted dashboard. Escalate persistent denials to an administrator |
| Setup token rejected | Verify that setup is still available and the intended server has the configured token. Re-enter secrets privately | Confirm the next setup step. If an account exists use login instead |
| Courses cannot open | Read **Betriebsbereitschaft**. Check the reserved path, public privacy page, SMTP and individual worker checkpoints | Recheck as a visitor. Escalate recurring failures to the operator |
| Heartbeat is fresh but intake paused | Compare payment, notification and drain times and oldest due mail. Check clocks. Restore the affected dependency | Watch two cycles. Keep intake manually paused if unsafe to resume |
| Payment interrupted or late evidence appears | Claim the case, compare environment, amount and references using [the investigation process](API.md#investigating-interrupted-paypal-checkout). Never create a second charge to test the first | Confirm one registration or verified release. Escalate unclear evidence to provider support and keep the hold |
| Participant has no confirmation | Check course mail jobs and SMTP history. Request a fresh link for an eligible pending registration | Verify the replacement works once. Escalate unresolved delivery without sharing the link |
| Contact submission received but mail missing | Inspect **Formularversand**, configured recipients and SMTP. Correct routing. Check provider acceptance before manual retry | Verify each recipient separately. Escalate uncertain delivery and avoid repeating successful sends |
| Warnings look old or unavailable | Check actual retrieval time, source status and configured freshness. Compare the relevant provider directly | Wait for a successful refresh. Escalate continuing outages and avoid claiming an all-clear |
| Edit conflicts or upload errors | Keep the unsaved tab. Compare the latest record in another tab. Reapply only intended edits and verify media references | Check saved content and storage before repeating an upload. Escalate uncertain cleanup with the operation reference |
| Image deletion fails | Review all references, including restricted course usage. Ask an authorized editor to remove obsolete references | Refresh the library. Never bypass server protection to force deletion |
| Upgrade or migration fails | Stop new writes and worker activity. Preserve evidence and follow [rollback](DEPLOYMENT.md#rollback) | Verify restored data, roles, media, pending deliveries and provider effects before reopening |

See [routine operations](OPERATIONS.md) for thresholds and [Courses](COURSES.md)
for normal staff workflows.
