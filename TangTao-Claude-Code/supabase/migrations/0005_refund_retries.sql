-- Provider refund ids that ended in failure. Their count makes each retry a new request at the provider,
-- and late or repeated events about an old attempt can be told apart from the current one.
alter table refunds add column failed_refs text[] not null default '{}';
