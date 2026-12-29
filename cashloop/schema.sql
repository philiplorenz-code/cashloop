create table if not exists bootstrap(hash text primary key);
create table if not exists users(id integer primary key, name text unique, password text, admin integer, prefs text default '{}', rev integer default 0, upload text unique);
create table if not exists sessions(hash text primary key, uid integer references users(id), expires integer);
create table if not exists invites(hash text primary key, expires integer);
create table if not exists bookings(uid integer, id text, day text, acct text, account text, amount integer, balance integer, party text, category text, transfer integer, parent text, original integer, primary key(uid,id));
create table if not exists booking_details(
 uid integer, id text, bank text, kind text, cadence text, contract text, counter_acct text, purpose text,
 primary key(uid,id), foreign key(uid,id) references bookings(uid,id) on delete cascade
) without rowid;
create table if not exists rules(uid integer, source text, role text, category text, transfer integer, party text, primary key(uid,source));
create table if not exists edits(uid integer, id text, role text, category text, transfer integer, party text, primary key(uid,id));
create table if not exists imports(uid integer, id text, stamp text default current_timestamp, count integer, added integer, primary key(uid,id));
create table if not exists receipts(uid integer, id text, stamp text default current_timestamp, image blob, content text, booking text, primary key(uid,id), unique(uid,booking));
create table if not exists integrations(uid integer, key text, value blob, primary key(uid,key));
create table if not exists delivery(uid integer, period text, status text, primary key(uid,period));
create table if not exists market_cache(symbol text primary key, tried integer not null, fetched integer default 0, payload text default '');
create table if not exists workflow_runs(
 id integer primary key,
 uid integer not null references users(id) on delete cascade,
 kind text not null,
 status text not null,
 created integer not null,
 ready integer not null,
 finished integer,
 attempt integer not null default 0,
 message text not null default ''
);
create unique index if not exists workflow_active on workflow_runs(uid,kind) where status in ('queued','running');
create index if not exists workflow_history on workflow_runs(uid,kind,id desc);
create index if not exists receipt_match_bookings on bookings(uid,amount,day) where original=0 and parent is null;
create table if not exists mcp_clients(
 id text primary key, redirect text not null, created integer not null default (unixepoch())
);
create table if not exists mcp_codes(
 hash text primary key, client_id text not null references mcp_clients(id) on delete cascade,
 uid integer not null references users(id) on delete cascade, redirect text not null,
 challenge text not null, scope text not null, expires integer not null
);
create table if not exists mcp_tokens(
 access text primary key, refresh text unique not null, client_id text not null references mcp_clients(id) on delete cascade,
 uid integer not null references users(id) on delete cascade, scope text not null,
 expires integer not null, refresh_expires integer not null
);
create index if not exists mcp_tokens_owner on mcp_tokens(uid);
create table if not exists push_devices(
 id text primary key not null,
 uid integer not null references users(id) on delete cascade,
 origin text not null,
 sealed blob not null,
 imports integer not null,
 last_test integer not null default 0
);
create index if not exists push_devices_owner on push_devices(uid,imports);
create table if not exists policies(
 uid integer not null references users(id) on delete cascade,
 id text not null, rev integer not null, sealed blob not null,
 grant_hash text, expires integer, primary key(uid,id)
);
create table if not exists lexware_sections(
 uid integer not null references users(id) on delete cascade,
 year text not null, kind text not null, payload text not null,
 primary key(uid,year,kind)
);
create table if not exists calendar_settings(
 uid integer primary key references users(id) on delete cascade,
 rev integer not null, config text not null, feed_hash text unique
);
create index if not exists calendar_dates on bookings(uid,day);

-- A balance observation is not a payment. Same-day syncs replace one observation.
create table if not exists bank_snapshots(
 uid integer not null references users(id) on delete cascade,
 acct text not null, day text not null, account text not null, balance integer not null,
 primary key(uid,acct,day)
) without rowid;
create table if not exists health_imports(uid integer primary key references users(id) on delete cascade, stamp integer not null);
create table if not exists health_sent(device text primary key references push_devices(id) on delete cascade, active text not null);

create table if not exists ai_budget(
 uid integer primary key references users(id) on delete cascade,
 minute integer not null, calls integer not null, daily integer not null
);

create table if not exists article_grants(
 uid integer primary key references users(id) on delete cascade, hash text unique not null
);
