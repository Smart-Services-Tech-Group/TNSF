import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle, ChevronDown, ChevronUp, Lock, RefreshCw, XCircle } from 'lucide-react';

export default function ApprovalControlPanel({ api, onChanged }) {
  const [items, setItems] = useState([]);
  const [canToggle, setCanToggle] = useState(false);
  const [pendingByModule, setPendingByModule] = useState({});
  const [expanded, setExpanded] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  async function refresh() {
    setLoading(true);
    setError('');
    try {
      const [settings, pending] = await Promise.all([
        api('/admin/approval-settings'),
        api('/admin/approvals/pending'),
      ]);
      setItems(settings.items || []);
      setCanToggle(Boolean(settings.canToggle));
      const map = {};
      for (const group of pending.modules || []) map[group.module] = group.items || [];
      setPendingByModule(map);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { refresh(); }, []);

  const totalPending = useMemo(
    () => items.reduce((sum, item) => sum + (Number(item.pendingCount) || 0), 0),
    [items],
  );
  const activeCount = useMemo(() => items.filter((item) => item.autoApprove).length, [items]);

  async function run(busyKey, action, fallbackMessage) {
    setNotice('');
    setError('');
    setBusy(busyKey);
    try {
      const data = await action();
      setNotice(data?.message || fallbackMessage);
      await refresh();
      await onChanged?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  function toggleModule(item) {
    const next = !item.autoApprove;
    if (!next) {
      const ok = window.confirm(
        `Turn OFF auto-approval for ${item.label}?\n\nNew items in this module will wait as pending until an editor or admin approves them.`,
      );
      if (!ok) return;
    }
    run(
      `toggle:${item.module}`,
      () => api(`/admin/approval-settings/${item.module}`, {
        method: 'PATCH',
        body: JSON.stringify({ autoApprove: next }),
      }),
      `${item.label}: auto-approval ${next ? 'ON' : 'OFF'}.`,
    );
  }

  function approveAll(moduleDefinition) {
    const count = moduleDefinition ? (moduleDefinition.pendingCount || 0) : totalPending;
    if (!count) return;
    const label = moduleDefinition ? moduleDefinition.label : 'all modules';
    const ok = window.confirm(`Approve all ${count} pending item(s) in ${label}?\n\nThey will become publicly visible immediately.`);
    if (!ok) return;
    run(
      moduleDefinition ? `approve-all:${moduleDefinition.module}` : 'approve-all',
      () => api('/admin/approvals/approve-all', {
        method: 'POST',
        body: JSON.stringify(moduleDefinition ? { module: moduleDefinition.module } : {}),
      }),
      'Pending items approved.',
    );
  }

  function approveItem(moduleKey, item) {
    run(
      `approve:${moduleKey}:${item._id}`,
      () => api(`/admin/approvals/${moduleKey}/${item._id}/approve`, {
        method: 'POST',
        body: JSON.stringify({}),
      }),
      'Item approved.',
    );
  }

  function rejectItem(moduleKey, item) {
    const answer = window.prompt(`Reason for rejecting "${item.title}" (optional):`, '');
    if (answer === null) return;
    run(
      `reject:${moduleKey}:${item._id}`,
      () => api(`/admin/approvals/${moduleKey}/${item._id}/reject`, {
        method: 'POST',
        body: JSON.stringify({ note: answer.trim() }),
      }),
      'Item rejected.',
    );
  }

  const isBusy = Boolean(busy);

  return (
    <>
      <div className="panel">
        <div className="approval-head">
          <div>
            <h3 style={{ marginTop: 0 }}>Approval Control — All Modules</h3>
            <p className="muted" style={{ margin: 0 }}>
              Each module has its own auto-approval switch. <strong>ON</strong> publishes new items immediately;
              <strong> OFF</strong> holds new items as pending until an editor or admin approves them one by one or with Approve All Pending.
              Editors can approve and reject items but cannot change switches.
            </p>
          </div>
          <button type="button" className="btn secondary" onClick={refresh} disabled={loading || isBusy}>
            <RefreshCw size={14} /> Refresh
          </button>
        </div>

        <div className="approval-summary">
          <span className="badge">{items.length} modules</span>
          <span className="badge">{activeCount} auto-approve ON</span>
          <span className="badge">{items.length - activeCount} manual approval</span>
          <span className={totalPending ? 'badge badge-pending' : 'badge'}>{totalPending} pending total</span>
        </div>

        {!canToggle && !loading && (
          <p className="approval-lock" role="note">
            <Lock size={14} /> Only Admin and Super Admin can change auto-approval switches. You can still approve or reject pending items.
          </p>
        )}

        {notice && <p className="ok" role="status">{notice}</p>}
        {error && <p className="alert" role="alert">{error}</p>}

        <div className="row-actions" style={{ marginTop: 14 }}>
          <button
            type="button"
            className="btn primary"
            disabled={!totalPending || isBusy || loading}
            onClick={() => approveAll(null)}
          >
            <CheckCircle size={14} /> {busy === 'approve-all' ? 'Approving…' : `Approve All Pending (${totalPending})`}
          </button>
        </div>
      </div>

      <div className="panel">
        {loading && !items.length ? <p className="muted">Loading approval settings…</p> : (
          <table className="approval-table">
            <thead>
              <tr>
                <th>Module</th>
                <th>Auto-approval</th>
                <th>Pending items</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => {
                const count = Number(item.pendingCount) || 0;
                const pendingItems = pendingByModule[item.module];
                const isExpanded = expanded === item.module;
                const toggleBusy = busy === `toggle:${item.module}`;
                return (
                  <React.Fragment key={item.module}>
                    <tr>
                      <td>
                        <strong>{item.label}</strong>
                        <br />
                        <small className="muted">{item.description}</small>
                      </td>
                      <td>
                        <div className="approval-switch-cell">
                          <button
                            type="button"
                            role="switch"
                            aria-checked={item.autoApprove}
                            aria-label={`Auto-approval for ${item.label}`}
                            className={item.autoApprove ? 'switch on' : 'switch'}
                            disabled={!canToggle || isBusy}
                            onClick={() => toggleModule(item)}
                          >
                            <span className="switch-knob" aria-hidden="true" />
                          </button>
                          <span>{item.autoApprove ? 'ON' : 'OFF'}</span>
                          {toggleBusy && <small className="muted">Saving…</small>}
                        </div>
                        {item.updatedByEmail && (
                          <small className="muted" style={{ display: 'block', marginTop: 4 }}>
                            Last changed by {item.updatedByEmail}
                            {item.updatedAt ? ` · ${new Date(item.updatedAt).toLocaleString()}` : ''}
                          </small>
                        )}
                      </td>
                      <td>
                        <span className={count ? 'badge badge-pending' : 'badge'}>{count}</span>
                      </td>
                      <td>
                        <div className="row-actions">
                          <button
                            type="button"
                            className="btn secondary"
                            disabled={isBusy || loading}
                            aria-expanded={isExpanded}
                            onClick={() => setExpanded(isExpanded ? '' : item.module)}
                          >
                            {isExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                            {count ? `View pending (${count})` : 'View'}
                          </button>
                          <button
                            type="button"
                            className="btn primary"
                            disabled={!count || isBusy || loading}
                            onClick={() => approveAll(item)}
                          >
                            <CheckCircle size={14} /> {busy === `approve-all:${item.module}` ? 'Approving…' : `Approve ${count || ''} Pending`}
                          </button>
                        </div>
                      </td>
                    </tr>
                    {isExpanded && (
                      <tr className="approval-pending-row">
                        <td colSpan={4}>
                          {pendingItems === undefined ? (
                            <p className="muted" style={{ margin: 0 }}>Loading pending {item.label.toLowerCase()}…</p>
                          ) : pendingItems.length === 0 ? (
                            <p className="muted" style={{ margin: 0 }}>No pending {item.label.toLowerCase()} items right now.</p>
                          ) : (
                            <table>
                              <thead>
                                <tr><th>Item</th><th>Submitted</th><th>Actions</th></tr>
                              </thead>
                              <tbody>
                                {pendingItems.map((pendingItem) => (
                                  <tr key={pendingItem._id}>
                                    <td>
                                      <strong>{pendingItem.title}</strong>
                                      {pendingItem.subtitle && <><br /><small className="muted">{pendingItem.subtitle}</small></>}
                                    </td>
                                    <td>{pendingItem.createdAt ? new Date(pendingItem.createdAt).toLocaleString() : '—'}</td>
                                    <td>
                                      <div className="row-actions">
                                        <button
                                          type="button"
                                          className="btn primary"
                                          disabled={isBusy}
                                          onClick={() => approveItem(item.module, pendingItem)}
                                        >
                                          <CheckCircle size={14} /> {busy === `approve:${item.module}:${pendingItem._id}` ? 'Approving…' : 'Approve'}
                                        </button>
                                        <button
                                          type="button"
                                          className="btn danger"
                                          disabled={isBusy}
                                          onClick={() => rejectItem(item.module, pendingItem)}
                                        >
                                          <XCircle size={14} /> {busy === `reject:${item.module}:${pendingItem._id}` ? 'Rejecting…' : 'Reject'}
                                        </button>
                                      </div>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          )}
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
