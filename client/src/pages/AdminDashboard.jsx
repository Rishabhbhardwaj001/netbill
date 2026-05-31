import { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { Navigate } from 'react-router-dom';
import API from '../api/axios';
import './AdminDashboard.css';

const AdminDashboard = () => {
  const { isAdmin } = useAuth();
  const [analytics, setAnalytics] = useState(null);
  const [recentInvoices, setRecentInvoices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Redirect non-admins
  if (!isAdmin) {
    return <Navigate to="/dashboard" replace />;
  }

  useEffect(() => {
    const fetchAnalytics = async () => {
      try {
        const [analyticsRes, invoicesRes] = await Promise.all([
          API.get('/admin/analytics'),
          API.get('/admin/recent-invoices?limit=10'),
        ]);
        setAnalytics(analyticsRes.data.data);
        setRecentInvoices(invoicesRes.data.data);
      } catch (err) {
        setError(err.response?.data?.message || 'Failed to load analytics');
      } finally {
        setLoading(false);
      }
    };

    fetchAnalytics();
  }, []);

  const formatCurrency = (val) => `$${(val || 0).toFixed(2)}`;
  const formatDate = (d) =>
    new Date(d).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });

  if (loading) {
    return (
      <div className="loading-screen">
        <div className="spinner" />
        <span>Loading analytics...</span>
      </div>
    );
  }

  if (error) {
    return (
      <div className="page-container">
        <div className="alert alert-error">{error}</div>
      </div>
    );
  }

  return (
    <div className="page-container" id="admin-page">
      <div className="page-header">
        <h1 className="page-title">📊 Revenue Dashboard</h1>
        <p className="page-subtitle">Business intelligence & growth analytics</p>
      </div>

      {/* KPI Cards */}
      <div className="admin-kpi-grid" id="kpi-grid">
        <div className="glass-card kpi-card kpi-card--primary" id="kpi-mrr">
          <span className="kpi-icon">💰</span>
          <div className="kpi-content">
            <span className="kpi-label">Monthly Recurring Revenue</span>
            <span className="kpi-value">{formatCurrency(analytics?.mrr)}</span>
          </div>
        </div>

        <div className="glass-card kpi-card" id="kpi-subscribers">
          <span className="kpi-icon">👥</span>
          <div className="kpi-content">
            <span className="kpi-label">Active Subscribers</span>
            <span className="kpi-value">{analytics?.activeSubscribers || 0}</span>
          </div>
        </div>

        <div className="glass-card kpi-card" id="kpi-churn">
          <span className="kpi-icon">📉</span>
          <div className="kpi-content">
            <span className="kpi-label">Churn Rate (30d)</span>
            <span className={`kpi-value ${analytics?.churnRate > 10 ? 'kpi-value--danger' : 'kpi-value--success'}`}>
              {analytics?.churnRate || 0}%
            </span>
          </div>
        </div>

        <div className="glass-card kpi-card" id="kpi-total-revenue">
          <span className="kpi-icon">📈</span>
          <div className="kpi-content">
            <span className="kpi-label">Total Revenue</span>
            <span className="kpi-value">{formatCurrency(analytics?.totalRevenue)}</span>
          </div>
        </div>
      </div>

      {/* Two Column Layout */}
      <div className="admin-columns">
        {/* Revenue by Plan */}
        <div className="glass-card glass-card--static admin-panel" id="revenue-by-plan">
          <h3 className="admin-panel-title">Revenue by Plan</h3>
          <div className="plan-revenue-list">
            {analytics?.revenueByPlan?.length > 0 ? (
              analytics.revenueByPlan.map((plan) => {
                const percentage = analytics.mrr > 0
                  ? ((plan.revenue / analytics.mrr) * 100).toFixed(0)
                  : 0;
                return (
                  <div key={plan._id} className="plan-revenue-item">
                    <div className="plan-revenue-header">
                      <span className="plan-revenue-name">{plan._id}</span>
                      <span className="plan-revenue-amount">
                        {formatCurrency(plan.revenue)}
                        <span className="plan-revenue-sub">
                          ({plan.subscribers} {plan.subscribers === 1 ? 'sub' : 'subs'})
                        </span>
                      </span>
                    </div>
                    <div className="plan-revenue-bar-bg">
                      <div
                        className="plan-revenue-bar-fill"
                        style={{ width: `${percentage}%` }}
                      />
                    </div>
                  </div>
                );
              })
            ) : (
              <p className="empty-text">No active subscriptions yet</p>
            )}
          </div>
        </div>

        {/* Subscription Status Distribution */}
        <div className="glass-card glass-card--static admin-panel" id="status-dist">
          <h3 className="admin-panel-title">Subscription Status</h3>
          <div className="status-grid">
            {Object.entries(analytics?.statusDistribution || {}).map(([status, count]) => (
              <div key={status} className={`status-card status-card--${status}`}>
                <span className="status-card-count">{count}</span>
                <span className="status-card-label">
                  {status.charAt(0).toUpperCase() + status.slice(1)}
                </span>
              </div>
            ))}
            {Object.keys(analytics?.statusDistribution || {}).length === 0 && (
              <p className="empty-text">No subscriptions yet</p>
            )}
          </div>

          <div className="admin-stats-extra">
            <div className="stat-row">
              <span className="stat-label">Total Users</span>
              <span className="stat-value">{analytics?.totalUsers || 0}</span>
            </div>
            <div className="stat-row">
              <span className="stat-label">Total Invoices</span>
              <span className="stat-value">{analytics?.totalInvoices || 0}</span>
            </div>
            <div className="stat-row">
              <span className="stat-label">Canceled (30d)</span>
              <span className="stat-value">{analytics?.canceledLast30Days || 0}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Revenue Over Time */}
      {analytics?.revenueOverTime?.length > 0 && (
        <div className="glass-card glass-card--static admin-panel" id="revenue-timeline">
          <h3 className="admin-panel-title">Revenue Timeline</h3>
          <div className="timeline-chart">
            {analytics.revenueOverTime.map((entry) => {
              const maxRev = Math.max(...analytics.revenueOverTime.map((e) => e.revenue));
              const barHeight = maxRev > 0 ? (entry.revenue / maxRev) * 100 : 0;
              return (
                <div key={entry.month} className="timeline-bar-group">
                  <span className="timeline-value">{formatCurrency(entry.revenue)}</span>
                  <div className="timeline-bar-bg">
                    <div
                      className="timeline-bar-fill"
                      style={{ height: `${barHeight}%` }}
                    />
                  </div>
                  <span className="timeline-label">{entry.month}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Recent Invoices Audit Trail */}
      <div className="glass-card glass-card--static admin-panel" id="audit-trail">
        <h3 className="admin-panel-title">Audit Trail — Recent Invoices</h3>
        {recentInvoices.length > 0 ? (
          <div className="table-wrapper">
            <table className="table">
              <thead>
                <tr>
                  <th>User</th>
                  <th>Plan</th>
                  <th>Amount</th>
                  <th>Status</th>
                  <th>Date</th>
                </tr>
              </thead>
              <tbody>
                {recentInvoices.map((inv) => (
                  <tr key={inv._id}>
                    <td>
                      <span className="text-sm">{inv.userId?.name || 'N/A'}</span>
                      <br />
                      <span className="text-xs text-tertiary">{inv.userId?.email || ''}</span>
                    </td>
                    <td>{inv.subscriptionId?.planId?.name || 'N/A'}</td>
                    <td style={{ fontWeight: 600 }}>
                      {formatCurrency(inv.amountPaid)}
                    </td>
                    <td>
                      <span
                        className={`badge ${
                          inv.status === 'paid'
                            ? 'badge-success'
                            : inv.status === 'failed'
                              ? 'badge-danger'
                              : 'badge-warning'
                        }`}
                      >
                        {inv.status}
                      </span>
                    </td>
                    <td className="text-sm">{formatDate(inv.invoiceDate)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="empty-text">No invoices yet</p>
        )}
      </div>
    </div>
  );
};

export default AdminDashboard;
