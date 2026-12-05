import { useEffect, useRef, useState } from 'react';
import { Button, Form, InlineAlert, TextField } from '@bcgov/design-system-react-components';
import { ChartColumn, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { ANALYTICS_RETENTION_DAYS } from '@rayfin-app/shared';

import { deleteInBatches } from '@/lib/delete-in-batches';
import { registryApi, type AdministratorList } from '@/lib/registry-api';

function message(error: unknown): string {
  return error instanceof Error ? error.message : 'The request could not be completed. Try again.';
}

function date(value: string): string {
  const parsed = new Date(value);
  return value && !Number.isNaN(parsed.getTime()) ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(parsed) : 'Not recorded';
}

function rows(count: number): string {
  return `${count.toLocaleString()} ${count === 1 ? 'record' : 'records'}`;
}

/**
 * Administrator-only tools: who can administer the registry, and the web-analytics
 * retention and deletion controls. The server authorizes every action again.
 */
export function AdminPanel({ currentUserId, onNotice }: { currentUserId: string; onNotice: (notice: string) => void }) {
  const [list, setList] = useState<AdministratorList | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [subject, setSubject] = useState('');
  const [note, setNote] = useState('');
  const [confirmRevoke, setConfirmRevoke] = useState<string | null>(null);
  const [analyticsUser, setAnalyticsUser] = useState('');
  const [confirmAnalyticsUser, setConfirmAnalyticsUser] = useState(false);
  const [retention, setRetention] = useState<{ state: 'running' | 'done' | 'error'; text: string }>({ state: 'running', text: 'Applying the retention period...' });
  const retentionStarted = useRef(false);

  // There is no scheduler for app functions, so the retention period is applied
  // whenever an administrator opens this page. Each call deletes a bounded batch.
  useEffect(() => {
    if (retentionStarted.current) return;
    retentionStarted.current = true;
    deleteInBatches(() => registryApi.purgeExpiredAnalytics())
      .then((result) => setRetention({
        state: 'done',
        text: result.deleted === 0
          ? `Retention period applied when this page opened: no records were older than ${ANALYTICS_RETENTION_DAYS} days.`
          : `Retention period applied when this page opened: deleted ${rows(result.deleted)} older than ${ANALYTICS_RETENTION_DAYS} days.${result.more ? ' More expired records remain. Choose Delete expired analytics.' : ''}`,
      }))
      .catch((cause: unknown) => setRetention({ state: 'error', text: `The retention period could not be applied automatically: ${message(cause)}` }));
  }, []);

  useEffect(() => {
    let active = true;
    registryApi.administrators()
      .then((result) => { if (active) { setList(result); setLoadError(null); } })
      .catch((cause: unknown) => { if (active) setLoadError(message(cause)); });
    return () => { active = false; };
  }, [refresh]);

  async function act(work: () => Promise<void>) {
    setPending(true);
    setError(null);
    try { await work(); }
    catch (cause) { setError(message(cause)); }
    finally { setPending(false); }
  }

  const grant = () => act(async () => {
    setList(await registryApi.grantAdministrator(subject.trim(), note.trim()));
    setSubject('');
    setNote('');
    onNotice('Administrator added. The change is recorded in the administrator audit log.');
  });

  const revoke = (id: string) => act(async () => {
    setList(await registryApi.revokeAdministrator(id));
    setConfirmRevoke(null);
    onNotice('Administrator removed. The change is recorded in the administrator audit log.');
  });

  const purge = () => act(async () => {
    let cutoff = '';
    const result = await deleteInBatches(async () => {
      const batch = await registryApi.purgeExpiredAnalytics();
      cutoff = batch.cutoff;
      return batch;
    });
    onNotice(`Deleted ${rows(result.deleted)} of web analytics received before ${date(cutoff)}.${result.more ? ' More expired records remain. Run the purge again.' : ''}`);
  });

  const deleteUser = () => act(async () => {
    const result = await deleteInBatches(() => registryApi.deleteUserAnalytics(analyticsUser.trim()));
    setConfirmAnalyticsUser(false);
    setAnalyticsUser('');
    onNotice(`Deleted ${rows(result.deleted)} of web analytics for that user.${result.more ? ' More records remain. Run the deletion again.' : ''}`);
  });

  return <div className="space-y-800">
    <section aria-labelledby="admin-people-heading" className="rounded-2xl border border-border bg-card p-500 sm:p-800">
      <h2 id="admin-people-heading" className="flex items-center gap-200 text-600 font-semibold leading-600"><ShieldCheck aria-hidden="true" className="icon-size-300 text-primary" />Administrators</h2>
      <p className="mt-200 max-w-form text-muted-foreground">Administrators can see every project and its history, load sample projects, and use the tools on this page. They can't edit projects they don't own or manage.</p>

      {loadError ? <div className="mt-500 space-y-300"><InlineAlert variant="danger" role="alert" title="Administrators could not be loaded" description={loadError} /><Button type="button" variant="secondary" onPress={() => { setLoadError(null); setRefresh((value) => value + 1); }}>Try again</Button></div>
        : !list ? <p role="status" className="mt-500 text-muted-foreground">Loading administrators...</p>
          : <div className="mt-500 space-y-500">
            <div>
              <h3 className="text-400 font-semibold">Set in code</h3>
              <p className="mt-100 text-200 text-muted-foreground">These bootstrap administrators are matched by their verified email. To change them, make a reviewed code change and deploy it.</p>
              <ul className="m-0 mt-300 list-none divide-y divide-border rounded-lg border border-border px-400" aria-label="Administrators set in code">
                {list.configured.map((email) => <li key={email} className="break-all py-300">{email}</li>)}
              </ul>
            </div>
            <div>
              <h3 className="text-400 font-semibold">Added in the app</h3>
              {list.administrators.length === 0 ? <p className="mt-300 rounded-lg border border-dashed border-border p-500 text-muted-foreground">No administrators have been added in the app.</p>
                : <ul className="m-0 mt-300 list-none divide-y divide-border rounded-lg border border-border px-400" aria-label="Administrators added in the app">
                  {list.administrators.map((entry) => <li key={entry.subject} className="flex flex-wrap items-center justify-between gap-300 py-400">
                    <div className="min-w-0">
                      {entry.note ? <p className="font-semibold">{entry.note}</p> : null}
                      {entry.email ? <p className="break-all" title={`Account ID ${entry.subject}`}>{entry.email}</p> : <p className="break-all font-monospace text-200">{entry.subject}</p>}
                      <p className="mt-100 text-200 text-muted-foreground">Added {date(entry.addedAt)}{entry.addedBy ? <> by <span className={entry.addedByEmail ? 'break-all' : 'break-all font-monospace'}>{entry.addedByEmail || entry.addedBy}</span></> : null}</p>
                    </div>
                    {entry.subject === currentUserId ? <span className="text-200 text-muted-foreground">You</span>
                      : confirmRevoke === entry.subject ? <div className="space-y-200"><p className="text-200">Remove this administrator?</p><div className="flex flex-wrap gap-200"><Button type="button" variant="secondary" isDisabled={pending} onPress={() => setConfirmRevoke(null)}>Keep administrator</Button><Button type="button" danger isDisabled={pending} onPress={() => void revoke(entry.subject)}>Remove administrator</Button></div></div>
                        : <Button type="button" variant="tertiary" isIconButton isDisabled={pending} aria-label={`Remove administrator ${entry.note || entry.email || entry.subject}`} onPress={() => setConfirmRevoke(entry.subject)}><Trash2 className="icon-size-200" /></Button>}
                  </li>)}
                </ul>}
            </div>
            <div className="registry-inputs rounded-lg border border-border bg-card p-400">
              <Form onSubmit={(event) => { event.preventDefault(); void grant(); }}>
                <TextField label="Administrator email or user ID" isRequired value={subject} onChange={setSubject} isDisabled={pending} description="Their email works once they have opened this app; otherwise use the account ID from their profile menu (top right)." />
                <div className="mt-400"><TextField label="Note (optional)" value={note} onChange={setNote} isDisabled={pending} maxLength={320} description="A name or role to help others recognise this person. It does not grant access." /></div>
                <div className="mt-400"><Button type="submit" isDisabled={pending}><Plus className="icon-size-200" />{pending ? 'Saving...' : 'Add administrator'}</Button></div>
              </Form>
            </div>
          </div>}
    </section>

    <section aria-labelledby="admin-analytics-heading" className="rounded-2xl border border-border bg-card p-500 sm:p-800">
      <h2 id="admin-analytics-heading" className="flex items-center gap-200 text-600 font-semibold leading-600"><ChartColumn aria-hidden="true" className="icon-size-300 text-primary" />Web analytics data</h2>
      <p className="mt-200 max-w-form text-muted-foreground">The app records page views, time on page and clicks with the signed-in user's ID, email and name. Records are kept for {ANALYTICS_RETENTION_DAYS} days after they are received.</p>
      <div className="mt-500 space-y-500">
        <div>
          <h3 className="text-400 font-semibold">Apply the retention period</h3>
          <p className="mt-100 text-200 text-muted-foreground">Deletes every record older than {ANALYTICS_RETENTION_DAYS} days. This runs automatically each time an administrator opens this page; every deletion is recorded in the analytics deletion log.</p>
          {retention.state === 'error'
            ? <div className="mt-300"><InlineAlert variant="warning" description={retention.text} /></div>
            : <p role="status" className="mt-300 text-200">{retention.text}</p>}
          <div className="mt-300"><Button type="button" variant="secondary" isDisabled={pending} onPress={() => void purge()}>{pending ? 'Working...' : 'Delete expired analytics'}</Button></div>
        </div>
        <div className="registry-inputs rounded-lg border border-border bg-card p-400">
          <h3 className="text-400 font-semibold">Delete one person's analytics</h3>
          <p className="mt-100 mb-300 text-200 text-muted-foreground">Use this for a deletion request. It removes every analytics record for that person. It does not change projects or their history.</p>
          <Form onSubmit={(event) => { event.preventDefault(); if (analyticsUser.trim()) setConfirmAnalyticsUser(true); }}>
            <TextField label="Email or user ID for analytics deletion" isRequired value={analyticsUser} onChange={(value) => { setAnalyticsUser(value); setConfirmAnalyticsUser(false); }} isDisabled={pending} />
            {confirmAnalyticsUser ? <div className="mt-400 space-y-200" role="group" aria-label="Confirm analytics deletion">
              <p className="text-200">Permanently delete all analytics records for this user ID?</p>
              <div className="flex flex-wrap gap-200"><Button type="button" variant="secondary" isDisabled={pending} onPress={() => setConfirmAnalyticsUser(false)}>Cancel</Button><Button type="button" danger isDisabled={pending} onPress={() => void deleteUser()}>Delete records</Button></div>
            </div> : <div className="mt-400"><Button type="submit" variant="secondary" isDisabled={pending}><Trash2 className="icon-size-200" />Delete analytics for this user</Button></div>}
          </Form>
        </div>
      </div>
    </section>

    {error ? <InlineAlert variant="danger" role="alert" description={error} /> : null}
  </div>;
}
