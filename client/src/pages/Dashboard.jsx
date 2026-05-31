import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import API from '../api/axios';
import './Dashboard.css';

const Dashboard = () => {
  const { user } = useAuth();
  const [subscription, setSubscription] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchSubscription = async () => {
      try {
        const res = await API.get('/subscriptions/current');
        setSubscription(res.data.data);
      } catch (err) {
        console.error('Failed to fetch subscription:', err);
      } finally {
        setLoading(false);
      }
    };

    fetchSubscription();
  }, []);

  const formatDate = (dateStr) => {
    if (!dateStr) return 'N/A';
    return new Date(dateStr).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
  };

  if (loading) {
    return (
      <div className="loading-screen">
        <div className="spinner" />
        <span>Loading dashboard...</span>
      </div>
    );
  }

  return (
    <div className="page-container" id="dashboard-page">
      <div className="page-header">
        <h1 className="page-title">
          Welcome back, {user?.name?.split(' ')[0]} 👋
        </h1>
        <p className="page-subtitle">Here's an overview of your account</p>
      </div>

      <div className="dashboard-grid">
        {/* Subscription Status Card */}
        <div className="glass-card dashboard-card" id="subscription-status-card">
          <div className="card-icon-wrapper card-icon--subscription">
            <span className="card-icon">📡</span>
          </div>
          <h2 className="card-title">Subscription Status</h2>
          {subscription ? (
            <>
              <div className="status-row">
                <span className={`status-dot status-dot--${subscription.status}`} />
                <span className="status-text">
                  {subscription.status.charAt(0).toUpperCase() + subscription.status.slice(1)}
                </span>
              </div>
              <div className="card-detail">
                <span className="detail-label">Plan</span>
                <span className="detail-value">{subscription.planId?.name || 'Unknown'}</span>
              </div>
              <div className="card-detail">
                <span className="detail-label">Next Billing</span>
                <span className="detail-value">{formatDate(subscription.currentPeriodEnd)}</span>
              </div>
            </>
          ) : (
            <div className="empty-state">
              <p className="empty-text">No active subscription</p>
              <Link to="/plans" className="btn btn-primary" id="cta-choose-plan">
                Choose a Plan
              </Link>
            </div>
          )}
        </div>

        {/* Plan Details Card */}
        <div className="glass-card dashboard-card" id="plan-details-card">
          <div className="card-icon-wrapper card-icon--plan">
            <span className="card-icon">🎬</span>
          </div>
          <h2 className="card-title">Plan Details</h2>
          {subscription?.planId ? (
            <>
              <div className="plan-highlight">
                <span className="plan-highlight-name">{subscription.planId.name}</span>
                <span className="plan-highlight-price">${subscription.planId.price}/mo</span>
              </div>
              <div className="card-detail">
                <span className="detail-label">Screens</span>
                <span className="detail-value">{subscription.planId.maxScreens} simultaneous</span>
              </div>
              <div className="card-detail">
                <span className="detail-label">Resolution</span>
                <span className="detail-value">{subscription.planId.resolution}</span>
              </div>
              <Link to="/plans" className="btn btn-secondary mt-4" id="change-plan-btn">
                Change Plan
              </Link>
            </>
          ) : (
            <div className="empty-state">
              <p className="empty-text">Subscribe to see plan details</p>
            </div>
          )}
        </div>

        {/* Quick Actions Card */}
        <div className="glass-card dashboard-card" id="quick-actions-card">
          <div className="card-icon-wrapper card-icon--actions">
            <span className="card-icon">⚡</span>
          </div>
          <h2 className="card-title">Quick Actions</h2>
          <div className="actions-list">
            <Link to="/watch" className="action-item" id="action-watch">
              <span className="action-icon">▶</span>
              <div>
                <span className="action-name">Start Watching</span>
                <span className="action-desc">Open the video player</span>
              </div>
            </Link>
            <Link to="/billing" className="action-item" id="action-billing">
              <span className="action-icon">📄</span>
              <div>
                <span className="action-name">View Invoices</span>
                <span className="action-desc">Billing history & receipts</span>
              </div>
            </Link>
            <Link to="/plans" className="action-item" id="action-plans">
              <span className="action-icon">📋</span>
              <div>
                <span className="action-name">Browse Plans</span>
                <span className="action-desc">Compare & upgrade</span>
              </div>
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Dashboard;
