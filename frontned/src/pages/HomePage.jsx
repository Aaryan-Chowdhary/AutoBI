import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import Sidebar from '../components/Sidebar';
import TopBar from '../components/TopBar';
import { useAuth } from '../context/AuthContext';
import { useDatasets } from '../context/DatasetContext';
import { api } from '../lib/api';

// Mock dashboard cards for UI demonstration
const recentDashboards = [
  { id: 'demo-1', name: 'Q4 Sales Performance', editedAt: 'Edited 2 hours ago', pinned: true, thumbnail: 'bar' },
  { id: 'demo-2', name: 'Customer Churn Analysis', editedAt: 'Edited yesterday', pinned: false, thumbnail: 'pie' },
  { id: 'demo-3', name: 'Marketing ROI Dashboard', editedAt: 'Edited 3 days ago', pinned: true, thumbnail: 'line' },
  { id: 'demo-4', name: 'Supply Chain Tracker', editedAt: 'Edited 1 week ago', pinned: false, thumbnail: 'multi' },
];

function BarChartThumb() {
  return (
    <svg viewBox="0 0 200 120" className="w-full h-full">
      <rect x="20" y="60" width="30" height="50" rx="4" fill="#93c5fd" />
      <rect x="60" y="30" width="30" height="80" rx="4" fill="#60a5fa" />
      <rect x="100" y="45" width="30" height="65" rx="4" fill="#3b82f6" />
      <rect x="140" y="20" width="30" height="90" rx="4" fill="#2563eb" />
    </svg>
  );
}

function PieChartThumb() {
  return (
    <svg viewBox="0 0 200 120" className="w-full h-full">
      <circle cx="100" cy="60" r="45" fill="none" stroke="#93c5fd" strokeWidth="20" strokeDasharray="70 213" />
      <circle cx="100" cy="60" r="45" fill="none" stroke="#3b82f6" strokeWidth="20" strokeDasharray="90 193" strokeDashoffset="-70" />
      <circle cx="100" cy="60" r="45" fill="none" stroke="#1d4ed8" strokeWidth="20" strokeDasharray="123 160" strokeDashoffset="-160" />
    </svg>
  );
}

function LineChartThumb() {
  return (
    <svg viewBox="0 0 200 120" className="w-full h-full">
      <polyline points="20,90 50,70 80,80 120,40 160,55 190,25" fill="none" stroke="#60a5fa" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      <polyline points="20,95 50,85 80,90 120,65 160,75 190,50" fill="none" stroke="#93c5fd" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" strokeDasharray="4 4" />
    </svg>
  );
}

function MultiChartThumb() {
  return (
    <svg viewBox="0 0 200 120" className="w-full h-full">
      <rect x="15" y="70" width="18" height="40" rx="3" fill="#93c5fd" />
      <rect x="38" y="50" width="18" height="60" rx="3" fill="#60a5fa" />
      <rect x="61" y="60" width="18" height="50" rx="3" fill="#3b82f6" />
      <line x1="100" y1="90" x2="130" y2="60" stroke="#60a5fa" strokeWidth="2" strokeLinecap="round" />
      <line x1="130" y1="60" x2="160" y2="70" stroke="#60a5fa" strokeWidth="2" strokeLinecap="round" />
      <line x1="160" y1="70" x2="185" y2="40" stroke="#60a5fa" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

const thumbnailMap = {
  bar: BarChartThumb,
  pie: PieChartThumb,
  line: LineChartThumb,
  multi: MultiChartThumb,
};

function HomePage() {
  const { user, isPro, isMaster } = useAuth();
  const { datasets } = useDatasets();
  const navigate = useNavigate();
  const [dbDashboards, setDbDashboards] = React.useState([]);
  const [loading, setLoading] = React.useState(true);
  const [showDatasetModal, setShowDatasetModal] = React.useState(false);
  const [selectedDataset, setSelectedDataset] = React.useState(null);
  const [createLoading, setCreateLoading] = React.useState(false);

  // Current session timestamp formatted
  const currentSessionTimestamp = new Date().toLocaleString('en-IN', { 
    month: 'short', 
    day: 'numeric', 
    year: 'numeric', 
    hour: '2-digit', 
    minute: '2-digit', 
    hour12: true 
  });

  React.useEffect(() => {
    const fetchDashboards = async () => {
      try {
        const data = await api('/dashboards');
        if (Array.isArray(data)) setDbDashboards(data);
      } catch (err) {
        console.error('Error fetching dashboards:', err);
      } finally {
        setLoading(false);
      }
    };
    fetchDashboards();
  }, []);

  const [pinnedDashboards, setPinnedDashboards] = React.useState([]);
  const [openMenuId, setOpenMenuId] = React.useState(null);

  const dashboards = dbDashboards;

  const togglePin = (id) => {
    setPinnedDashboards((prev) =>
      prev.includes(id) ? prev.filter((pid) => pid !== id) : [...prev, id]
    );
  };

  const handleOpenStudio = (dashboardId) => {
    navigate(`/studio/${dashboardId}`);
  };

  const handleDeleteDashboard = async (dashboardId) => {
    if (!window.confirm('Are you sure you want to delete this dashboard? This action cannot be undone.')) {
      return;
    }
    try {
      await api(`/dashboards/${dashboardId}`, { method: 'DELETE' });
      setDbDashboards(prev => prev.filter(d => d.id !== dashboardId));
      setOpenMenuId(null);
    } catch (err) {
      console.error('Failed to delete dashboard:', err);
      alert('Failed to delete dashboard.');
    }
  };

  const handleCreateFromDataset = async () => {
    if (!selectedDataset) return;
    setCreateLoading(true);
    try {
      const newDash = await api('/dashboards', {
        method: 'POST',
        body: JSON.stringify({
          name: selectedDataset.name.replace(/\.csv$/i, '') + ' Dashboard',
          dataset_id: selectedDataset.id,
        })
      });
      setShowDatasetModal(false);
      setSelectedDataset(null);
      navigate(`/studio/${newDash.id}`);
    } catch (err) {
      console.error('Failed to create dashboard:', err);
      alert(err.message || 'Failed to create dashboard. Please try again.');
    } finally {
      setCreateLoading(false);
    }
  };

  // Only cleaned datasets shown in the picker modal
  const cleanedDatasets = datasets.filter(d => d.name?.toLowerCase().startsWith('cleaned_'));

  return (
    <div className="h-screen flex bg-[#f8f9fb] overflow-hidden">
      <Sidebar />

      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <TopBar pageTitle="Workspace Home" />

        <main className="flex-1 overflow-y-auto px-8 py-6 home-scrollbar">

          {/* Quick Stats Bar */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
            {[
              { label: 'Total Dashboards', value: dbDashboards.length.toString(), icon: 'dashboard', color: 'from-blue-500 to-blue-600' },
              { label: 'Available Datasets', value: datasets.length.toString(), icon: 'database', color: 'from-emerald-500 to-emerald-600' },
              { label: 'Plan', value: isMaster ? 'Master (Full Access)' : isPro ? 'Pro Plan' : 'Basic Plan', icon: 'workspace_premium', color: 'from-violet-500 to-violet-600' },
              { label: 'Last Updated', value: currentSessionTimestamp, icon: 'schedule', color: 'from-amber-500 to-orange-500' },
            ].map((stat) => (
              <div
                key={stat.label}
                className="bg-white rounded-2xl border border-gray-100 p-4 flex items-center gap-4 hover:shadow-md hover:border-gray-200 transition-all duration-300 group"
              >
                <div className={`w-11 h-11 rounded-xl bg-linear-to-br ${stat.color} flex items-center justify-center shadow-lg shadow-gray-200/50 group-hover:scale-105 transition-transform`}>
                  <span className="material-symbols-outlined text-white text-xl">{stat.icon}</span>
                </div>
                <div>
                  <p className="text-xs text-gray-400 font-medium">{stat.label}</p>
                  <p className="text-lg font-bold text-[#111318] leading-tight">{stat.value}</p>
                </div>
              </div>
            ))}
          </div>

          {/* Create New */}
          <h2 className="text-xl font-bold text-[#111318] mb-5">Create New</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5 mb-10">
            <div
              onClick={() => navigate('/upload')}
              className="group bg-white rounded-2xl border border-gray-200 p-6 hover:shadow-lg hover:border-primary/30 hover:-translate-y-0.5 transition-all duration-300 cursor-pointer relative overflow-hidden"
            >
              <div className="absolute -right-6 -bottom-6 w-28 h-28 bg-blue-50 rounded-full opacity-0 group-hover:opacity-100 transition-opacity duration-500" />
              <div className="absolute -right-2 -bottom-2 w-16 h-16 bg-blue-100 rounded-full opacity-0 group-hover:opacity-60 transition-opacity duration-500 delay-100" />
              <div className="relative z-10">
                <div className="w-12 h-12 rounded-2xl bg-linear-to-br from-blue-500 to-blue-600 flex items-center justify-center shadow-lg shadow-blue-200/50 mb-5">
                  <span className="material-symbols-outlined text-white text-2xl">add_to_drive</span>
                </div>
                <h3 className="text-base font-bold text-[#111318] mb-2">Create with Raw Data</h3>
                <p className="text-sm text-gray-500 leading-relaxed mb-5">
                  Automagically clean your raw CSV or Excel data using our Pandas AI engine.
                </p>
                <span className="text-primary text-sm font-semibold inline-flex items-center gap-1 group-hover:gap-2 transition-all">
                  Upload File
                  <span className="material-symbols-outlined text-lg">arrow_forward</span>
                </span>
              </div>
            </div>

            <div
              onClick={() => { setSelectedDataset(null); setShowDatasetModal(true); }}
              className="group bg-white rounded-2xl border border-gray-200 p-6 hover:shadow-lg hover:border-violet-300/50 hover:-translate-y-0.5 transition-all duration-300 cursor-pointer relative overflow-hidden"
            >
              <div className="absolute -right-6 -bottom-6 w-28 h-28 bg-violet-50 rounded-full opacity-0 group-hover:opacity-100 transition-opacity duration-500" />
              <div className="absolute -right-2 -bottom-2 w-16 h-16 bg-violet-100 rounded-full opacity-0 group-hover:opacity-60 transition-opacity duration-500 delay-100" />
              <div className="relative z-10">
                <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-violet-500 to-violet-600 flex items-center justify-center shadow-lg shadow-violet-200/50 mb-5">
                  <span className="material-symbols-outlined text-white text-2xl">dashboard_customize</span>
                </div>
                <h3 className="text-base font-bold text-[#111318] mb-2">Create With Cleaned Data</h3>
                <p className="text-sm text-gray-500 leading-relaxed mb-5">
                  Create dashboards using your cleaned datasets. Get insights, drag and drop charts, KPIs, and tables onto a canvas.
                </p>
                <span className="text-violet-500 text-sm font-semibold inline-flex items-center gap-1 group-hover:gap-2 transition-all">
                  Get Started
                  <span className="material-symbols-outlined text-lg">arrow_forward</span>
                </span>
              </div>
            </div>
          </div>

          {/* Dashboards Section */}
          {dashboards.length > 0 ? (
            <>
              {pinnedDashboards.length > 0 && (
                <>
                  <div className="flex items-center gap-2 mb-5">
                    <span className="material-symbols-outlined text-amber-500 text-xl">star</span>
                    <h2 className="text-xl font-bold text-[#111318]">Pinned Dashboards</h2>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 mb-10">
                    {dashboards
                      .filter((d) => pinnedDashboards.includes(d.id))
                      .map((dashboard) => {
                        const ThumbComponent = thumbnailMap[dashboard.thumbnail];
                        return (
                          <DashboardCard
                            key={`pinned-${dashboard.id}`}
                            dashboard={dashboard}
                            isPinned={true}
                            onTogglePin={togglePin}
                            onOpen={handleOpenStudio}
                            onDelete={handleDeleteDashboard}
                            ThumbComponent={ThumbComponent}
                            openMenuId={openMenuId}
                            setOpenMenuId={setOpenMenuId}
                          />
                        );
                      })}
                  </div>
                </>
              )}

              <div className="flex items-center justify-between mb-5">
                <h2 className="text-xl font-bold text-[#111318]">Recent Dashboards</h2>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 mb-8">
                {dashboards.map((dashboard) => {
                  const ThumbComponent = thumbnailMap[dashboard.thumbnail] || thumbnailMap.bar;
                  return (
                    <DashboardCard
                      key={dashboard.id}
                      dashboard={dashboard}
                      isPinned={pinnedDashboards.includes(dashboard.id)}
                      onTogglePin={togglePin}
                      onOpen={handleOpenStudio}
                      onDelete={handleDeleteDashboard}
                      ThumbComponent={ThumbComponent}
                      openMenuId={openMenuId}
                      setOpenMenuId={setOpenMenuId}
                    />
                  );
                })}
              </div>
            </>
          ) : (
            <div className="bg-white rounded-2xl border border-gray-200 p-12 text-center">
              <div className="w-24 h-24 rounded-3xl bg-linear-to-br from-blue-50 to-indigo-50 flex items-center justify-center mx-auto mb-6">
                <span className="material-symbols-outlined text-5xl text-blue-200">dashboard_customize</span>
              </div>
              <h3 className="text-lg font-bold text-gray-800 mb-2">No dashboards yet</h3>
              <p className="text-sm text-gray-400 max-w-md mx-auto mb-6">
                Create your first dashboard by opening the Studio and dragging visualizations onto the canvas.
              </p>
              <button
                onClick={() => handleOpenStudio('new')}
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-primary text-white text-sm font-bold rounded-xl hover:bg-blue-700 shadow-lg shadow-primary/20 transition-all hover:scale-105 active:scale-95"
              >
                <span className="material-symbols-outlined text-lg">brush</span>
                Open Studio
              </button>
            </div>
          )}
        </main>
      </div>

      {/* ── Dataset Selector Modal ─────────────────────────────────── */}
      {showDatasetModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" onClick={() => setShowDatasetModal(false)}>
          {/* Backdrop */}
          <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" />

          {/* Modal */}
          <div
            className="relative bg-white rounded-3xl shadow-2xl w-full max-w-lg overflow-hidden"
            onClick={e => e.stopPropagation()}
          >
            {/* Header */}
            <div className="px-6 pt-6 pb-4 border-b border-gray-100">
              <div className="flex items-center justify-between mb-1">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-violet-500 to-violet-600 flex items-center justify-center shadow-lg shadow-violet-200/50">
                    <span className="material-symbols-outlined text-white text-xl">folder_open</span>
                  </div>
                  <div>
                    <h2 className="text-lg font-bold text-gray-900">Select a Cleaned Dataset</h2>
                    <p className="text-xs text-gray-400">Only your cleaned files are shown</p>
                  </div>
                </div>
                <button
                  onClick={() => setShowDatasetModal(false)}
                  className="w-8 h-8 flex items-center justify-center rounded-lg hover:bg-gray-100 text-gray-400 transition-colors"
                >
                  <span className="material-symbols-outlined text-xl">close</span>
                </button>
              </div>
            </div>

            {/* Dataset list */}
            <div className="px-6 py-4 max-h-72 overflow-y-auto flex flex-col gap-2">
              {cleanedDatasets.length === 0 ? (
                <div className="py-10 text-center">
                  <span className="material-symbols-outlined text-5xl text-gray-200 block mb-3">folder_off</span>
                  <p className="text-sm font-bold text-gray-400">No cleaned datasets found</p>
                  <p className="text-xs text-gray-400 mt-1">Upload and clean a raw file first to see it here.</p>
                  <button
                    onClick={() => { setShowDatasetModal(false); navigate('/upload'); }}
                    className="mt-4 px-4 py-2 bg-blue-50 text-blue-600 text-xs font-bold rounded-xl hover:bg-blue-100 transition-all"
                  >
                    Go to Upload →
                  </button>
                </div>
              ) : (
                cleanedDatasets.map(ds => (
                  <button
                    key={ds.id}
                    onClick={() => setSelectedDataset(ds)}
                    className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl border-2 transition-all text-left ${
                      selectedDataset?.id === ds.id
                        ? 'border-violet-500 bg-violet-50'
                        : 'border-gray-100 hover:border-gray-200 hover:bg-gray-50'
                    }`}
                  >
                    {/* File icon */}
                    <div className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                      selectedDataset?.id === ds.id ? 'bg-violet-100' : 'bg-emerald-50'
                    }`}>
                      <span className={`material-symbols-outlined text-[20px] ${
                        selectedDataset?.id === ds.id ? 'text-violet-500' : 'text-emerald-500'
                      }`}>table_chart</span>
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-gray-800 truncate">{ds.name}</p>
                      <p className="text-[11px] text-gray-400 mt-0.5">
                        {ds.row_count ? `${ds.row_count.toLocaleString()} rows` : ''}
                        {ds.row_count && ds.created_at ? '  ·  ' : ''}
                        {ds.created_at ? new Date(ds.created_at).toLocaleDateString() : ''}
                      </p>
                    </div>
                    {selectedDataset?.id === ds.id && (
                      <span className="material-symbols-outlined text-violet-500 shrink-0" style={{ fontVariationSettings: '"FILL" 1' }}>check_circle</span>
                    )}
                  </button>
                ))
              )}
            </div>

            {/* Footer */}
            <div className="px-6 py-4 border-t border-gray-100 flex items-center justify-between gap-3">
              <button
                onClick={() => setShowDatasetModal(false)}
                className="px-4 py-2 text-sm font-semibold text-gray-500 hover:bg-gray-100 rounded-xl transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleCreateFromDataset}
                disabled={!selectedDataset || createLoading}
                className={`flex items-center gap-2 px-5 py-2.5 bg-violet-600 text-white text-sm font-bold rounded-xl shadow-lg shadow-violet-200/50 transition-all ${
                  !selectedDataset || createLoading
                    ? 'opacity-50 cursor-not-allowed'
                    : 'hover:bg-violet-700 hover:scale-[1.02] active:scale-[0.98]'
                }`}
              >
                <span className={`material-symbols-outlined text-lg ${createLoading ? 'animate-spin' : ''}`}>
                  {createLoading ? 'hourglass_empty' : 'dashboard_customize'}
                </span>
                {createLoading ? 'Creating...' : 'Create Dashboard'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function DashboardCard({ dashboard, isPinned, onTogglePin, onOpen, onDelete, ThumbComponent, openMenuId, setOpenMenuId }) {
  const isMenuOpen = openMenuId === dashboard.id;

  return (
    <div
      onClick={() => onOpen(dashboard.id)}
      className="group bg-white rounded-2xl border border-gray-200 hover:shadow-lg hover:border-gray-300 hover:-translate-y-0.5 transition-all duration-300 cursor-pointer relative"
    >
      <div className="h-32 bg-linear-to-br from-blue-50 to-slate-50 flex items-center justify-center p-4 relative overflow-hidden rounded-t-2xl">
        <ThumbComponent />
        <button
          onClick={(e) => { e.stopPropagation(); onTogglePin(dashboard.id); }}
          className={`absolute top-3 right-3 w-7 h-7 rounded-lg flex items-center justify-center transition-all duration-200 ${
            isPinned
              ? 'bg-amber-100 text-amber-500'
              : 'bg-white/80 text-gray-300 opacity-0 group-hover:opacity-100'
          }`}
        >
          <span className="material-symbols-outlined text-base" style={{ fontVariationSettings: isPinned ? '"FILL" 1' : '"FILL" 0' }}>
            star
          </span>
        </button>
      </div>
      <div className="p-4 flex items-center justify-between">
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold text-[#111318] truncate">{dashboard.name}</h3>
          <p className="text-xs text-gray-400 mt-0.5">{dashboard.editedAt || new Date(dashboard.updated_at).toLocaleDateString()}</p>
        </div>
        <div className="relative">
          <button
            onClick={(e) => {
              e.stopPropagation();
              setOpenMenuId(isMenuOpen ? null : dashboard.id);
            }}
            className="w-8 h-8 flex items-center justify-center rounded-lg hover:bg-gray-100 text-gray-400 hover:text-gray-600 transition-colors"
          >
            <span className="material-symbols-outlined text-xl">more_vert</span>
          </button>
          {isMenuOpen && (
            <div className="absolute right-0 top-9 w-44 bg-white rounded-xl shadow-xl border border-gray-100 py-1.5 z-50">
              <button onClick={(e) => { e.stopPropagation(); onOpen(dashboard.id); }} className="w-full px-4 py-2 text-left text-sm text-gray-600 hover:bg-gray-50 flex items-center gap-2.5 transition-colors">
                <span className="material-symbols-outlined text-base text-gray-400">open_in_new</span>
                Open in Studio
              </button>
              <button className="w-full px-4 py-2 text-left text-sm text-gray-600 hover:bg-gray-50 flex items-center gap-2.5 transition-colors">
                <span className="material-symbols-outlined text-base text-gray-400">edit</span>
                Rename
              </button>
              <div className="h-px bg-gray-100 my-1" />
              <button onClick={(e) => { e.stopPropagation(); onDelete(dashboard.id); }} className="w-full px-4 py-2 text-left text-sm text-red-500 hover:bg-red-50 flex items-center gap-2.5 transition-colors">
                <span className="material-symbols-outlined text-base">delete</span>
                Delete
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default HomePage;
