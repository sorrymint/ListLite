select cron.unschedule('purge-deleted-tasks');

select cron.schedule(
	'purge-deleted-tasks',
	'0 */12 * * *',
	$cron$delete from public.tasks where deleted and deleted_at <= now() - interval '336 hours'$cron$
);
