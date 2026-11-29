import { useState, useEffect, useRef, useCallback } from 'react';
import { Link, useNavigate, useLocation, useSearchParams, useMatch } from 'react-router-dom';
import { fetchReleases, createRelease, deleteRelease } from '../services/api.js';
import Breadcrumb from '../components/Breadcrumb.jsx';
import StatusBadge from '../components/StatusBadge.jsx';
import NewReleaseModal from '../components/NewReleaseModal.jsx';
import ConfirmModal from '../components/ConfirmModal.jsx';
import Toast from '../components/Toast.jsx';
import ReleasePanel from '../components/ReleasePanel.jsx';

const PANEL_TRANSITION_MS = 450; // keep in sync with --panel-duration in App.css

const STATUSES = [
  { value: 'planned', label: 'Planned' },
  { value: 'ongoing', label: 'Ongoing' },
  { value: 'done', label: 'Done' },
];

function ReleaseListPage() {
  const [releases, setReleases] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false); // keep the table mounted (dimmed) while re-sorting or filtering
  const [offset, setOffset] = useState(0);
  const [hasNextPage, setHasNextPage] = useState(false);
  const [error, setError] = useState(null);
  const [showModal, setShowModal] = useState(false);
  
  // Custom UI State
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [toast, setToast] = useState(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedSort = searchParams.get('sort');
  const sort = ['DATE_ASC', 'DATE_DESC'].includes(requestedSort) ? requestedSort : 'STATUS';
  // No `status` param = every status. `status=` (empty) = user unchecked all.
  const statusParam = searchParams.get('status');
  const selectedStatuses = statusParam === null ? STATUSES.map(s => s.value) : STATUSES.map(s => s.value).filter(v => statusParam.split(',').includes(v));
  const statusKey = selectedStatuses.join(',');
  const filtering = selectedStatuses.length < STATUSES.length;
  // Router URL updates land in a transition; mirror them so checkboxes flip instantly.
  const [checkedStatuses, setCheckedStatuses] = useState(selectedStatuses);
  useEffect(() => { setCheckedStatuses(statusKey ? statusKey.split(',') : []); }, [statusKey]);
  const loadRequest = useRef(0);
  
  const navigate = useNavigate();
  const location = useLocation();

  // /releases/:id keeps the list mounted and slides the detail panel in from the right.
  const routeId = useMatch('/releases/:id')?.params.id ?? null;
  const panelOpen = Boolean(routeId);
  // Keep showing the last release while the panel slides out, then unmount it.
  const [panelId, setPanelId] = useState(routeId);
  const [refreshKey, setRefreshKey] = useState(0);
  const [newReleaseId, setNewReleaseId] = useState(null);
  const listDirty = useRef(false);
  useEffect(() => {
    if (routeId) { setPanelId(routeId); return undefined; }
    const timer = setTimeout(() => setPanelId(null), PANEL_TRANSITION_MS);
    if (listDirty.current) { listDirty.current = false; setRefreshKey(k => k + 1); }
    return () => clearTimeout(timer);
  }, [routeId]);

  const releasePath = (id) => ({ pathname: `/releases/${id}`, search: location.search });
  const closePanel = useCallback(() => navigate({ pathname: '/', search: location.search }), [navigate, location.search]);
  const patchRow = useCallback((updated) => {
    setReleases(rows => rows.map(row => {
      if (row.id !== updated.id || row.status === updated.status) return row;
      listDirty.current = true;
      return { ...row, status: updated.status };
    }));
  }, []);

  const loadReleases = async () => {
    const request = ++loadRequest.current;
    try {
      setLoading(true);
      const data = await fetchReleases(offset, sort, filtering ? selectedStatuses : null);
      if (request !== loadRequest.current) return;
      if (!data.nodes.length && offset > 0) { setOffset(Math.max(0, offset - 20)); return; }
      setReleases(data.nodes);
      setHasNextPage(data.pageInfo.hasNextPage);
      setError(null);
      setLoaded(true);
    } catch (err) {
      if (request !== loadRequest.current) return;
      setError(err.message);
      console.error(err);
    } finally {
      if (request === loadRequest.current) setLoading(false);
    }
  };

  useEffect(() => {
    loadReleases();
    return () => { loadRequest.current++; };
  }, [offset, sort, statusKey, refreshKey]);

  const updateParams = (change) => {
    setOffset(0);
    setSearchParams(previous => { const next = new URLSearchParams(previous); change(next); return next; });
  };

  // Date header cycles: default (status order) -> earliest first -> latest first -> default.
  const toggleDateSort = () => updateParams(next => {
    const following = { STATUS: 'DATE_ASC', DATE_ASC: 'DATE_DESC', DATE_DESC: null }[sort];
    if (following) next.set('sort', following); else next.delete('sort');
  });

  const toggleStatus = (value) => {
    const chosen = STATUSES.map(s => s.value).filter(v => (v === value) !== checkedStatuses.includes(v));
    setCheckedStatuses(chosen);
    updateParams(next => {
      if (chosen.length === STATUSES.length) next.delete('status');
      else next.set('status', chosen.join(','));
    });
  };

  const resetStatuses = () => {
    setCheckedStatuses(STATUSES.map(s => s.value));
    updateParams(next => next.delete('status'));
  };

  const dateSortLabel = { STATUS: 'Sort by date, earliest first', DATE_ASC: 'Sort by date, latest first', DATE_DESC: 'Clear date sort' }[sort];

  const handleCreate = async (data) => {
    const created = await createRelease(data);
    // Stay on the list: refresh it, confirm with a toast and briefly highlight the new row.
    if (routeId) closePanel();
    setRefreshKey(k => k + 1);
    setNewReleaseId(created.id);
    setToast({ message: `Release "${created.name}" created.`, type: 'success' });
  };

  useEffect(() => {
    if (!newReleaseId) return undefined;
    const timer = setTimeout(() => setNewReleaseId(null), 2500);
    return () => clearTimeout(timer);
  }, [newReleaseId]);

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteRelease(deleteTarget.id);
      if (deleteTarget.id === routeId) closePanel();
      await loadReleases();
      setToast({ message: 'Release deleted.', type: 'success' });
    } catch (err) {
      console.error('Failed to delete release:', err);
      setToast({ message: 'Failed to delete release.', type: 'error' });
    } finally {
      setDeleteTarget(null);
    }
  };

  const handlePanelSaved = (updated) => {
    patchRow(updated);
    closePanel();
    setToast({ message: 'Notes saved.', type: 'success' });
  };

  const handlePanelDeleted = () => {
    listDirty.current = true;
    closePanel();
    setToast({ message: 'Release deleted.', type: 'success' });
  };

  const formatDate = (dateStr) => {
    return new Date(dateStr).toLocaleString(undefined, {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: '2-digit', minute: '2-digit', timeZoneName: 'short',
    });
  };

  return (
    <div className={`page release-list-page workspace${panelOpen ? ' is-open' : ''}`}>
     <div className="list-pane">
      <div className="page-header">
        <Breadcrumb items={[{ label: 'All releases' }]} />
        <button
          className="btn btn-primary btn-new-release"
          onClick={() => setShowModal(true)}
        >
          New release <span className="btn-icon" aria-hidden="true">＋</span>
        </button>
      </div>

      <fieldset className="status-filter">
        <legend>Status</legend>
        {STATUSES.map(({ value, label }) => (
          <label key={value} className={`filter-chip filter-chip--${value}`}>
            <input type="checkbox" checked={checkedStatuses.includes(value)} onChange={() => toggleStatus(value)} />
            <span className="filter-chip-dot" aria-hidden="true" />
            {label}
          </label>
        ))}
        {checkedStatuses.length < STATUSES.length && <button type="button" className="filter-reset" onClick={resetStatuses}>Reset</button>}
      </fieldset>

      {loading && !loaded && <div className="loading">Loading releases...</div>}
      {error && <div className="error-message" role="alert">{error} <button className="btn btn-secondary" onClick={loadReleases}>Try again</button></div>}

      {loaded && !error && (
        <div className={`table-container${loading ? ' is-refreshing' : ''}`} aria-busy={loading}>
          <table className="release-table">
            <thead>
              <tr>
                <th>Release</th>
                <th aria-sort={{ DATE_ASC: 'ascending', DATE_DESC: 'descending' }[sort] || 'none'}>
                  <button type="button" className={`sort-header${sort === 'STATUS' ? '' : ' is-active'}`} onClick={toggleDateSort} aria-label={dateSortLabel} title={dateSortLabel}>
                    Date
                    <svg className="sort-icon" viewBox="0 0 10 14" aria-hidden="true">
                      <path className={`sort-icon-up${sort === 'DATE_ASC' ? ' on' : ''}`} d="M5 1 9 5.5H1z" />
                      <path className={`sort-icon-down${sort === 'DATE_DESC' ? ' on' : ''}`} d="M5 13 1 8.5h8z" />
                    </svg>
                  </button>
                </th>
                <th>Status</th>
                <th className="col-view"><span className="sr-only">Open release</span></th>
                <th><span className="sr-only">Delete release</span></th>
              </tr>
            </thead>
            <tbody>
              {releases.length === 0 ? (
                <tr>
                  <td colSpan={5} className="empty-state">
                    {!filtering ? 'No releases yet. Create your first release!'
                      : selectedStatuses.length ? 'No releases match the selected statuses.'
                      : 'Select at least one status to see releases.'}
                  </td>
                </tr>
              ) : (
                releases.map((release) => (
                  <tr key={release.id} className={[release.id === routeId && 'is-selected', release.id === newReleaseId && 'is-new'].filter(Boolean).join(' ') || undefined}>
                    <td className="release-name"><Link to={releasePath(release.id)} aria-current={release.id === routeId ? 'true' : undefined}>{release.name}</Link></td>
                    <td className="release-date">{formatDate(release.releaseDate)}</td>
                    <td>
                      <StatusBadge status={release.status} />
                    </td>
                    <td className="col-view">
                      <button
                        className="btn btn-sm btn-view"
                        aria-label={`View ${release.name}`}
                        onClick={() => navigate(releasePath(release.id))}
                      >
                        View <span className="btn-icon-sm">👁</span>
                      </button>
                    </td>
                    <td>
                      <button
                        className="btn btn-sm btn-delete"
                        aria-label={`Delete ${release.name}`}
                        onClick={() => setDeleteTarget(release)}
                      >
                        Delete <span className="btn-icon-sm">🗑</span>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {!loading && !error && (offset > 0 || hasNextPage) && (
        <nav className="pagination" aria-label="Release pages">
          <button className="btn btn-secondary" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 20))}>Previous</button>
          <span>Page {Math.floor(offset / 20) + 1}</span>
          <button className="btn btn-secondary" disabled={!hasNextPage} onClick={() => setOffset(offset + 20)}>Next</button>
        </nav>
      )}

     </div>

      <aside className="detail-pane" aria-label="Release details" aria-hidden={!panelOpen} {...(panelOpen ? {} : { inert: '' })}>
        <div className="detail-pane-inner">
          {panelId && (
            <ReleasePanel
              key={panelId}
              id={panelId}
              isOpen={panelOpen}
              onClose={closePanel}
              onSaved={handlePanelSaved}
              onDeleted={handlePanelDeleted}
              onStatusChange={patchRow}
            />
          )}
        </div>
      </aside>

      <NewReleaseModal
        isOpen={showModal}
        onClose={() => setShowModal(false)}
        onSubmit={handleCreate}
      />

      <ConfirmModal
        isOpen={!!deleteTarget}
        title="Delete Release"
        message={`Are you sure you want to delete "${deleteTarget?.name}"?`}
        confirmText="Delete"
        type="danger"
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />

      <div className="toast-container">
        {toast && (
          <Toast
            message={toast.message}
            type={toast.type}
            onClose={() => setToast(null)}
          />
        )}
      </div>
    </div>
  );
}

export default ReleaseListPage;
