import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import API from '../api/axios';
import InvoiceRow from '../components/InvoiceRow';
import './Billing.css';

const Billing = () => {
  const [subscription, setSubscription] = useState(null);
  const [invoices, setInvoices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [canceling, setCanceling] = useState(false);
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [message, setMessage] = useState({ type: '', text: '' });
  const navigate = useNavigate();

  useEffect(() => {
    const fetchData = async () => {
      try {
        const [subRes, invRes] = await Promise.all([
          API.get('/subscriptions/current'),
          API.get('/subscriptions/invoices'),
        ]);
        setSubscription(subRes.data.data);
        setInvoices(invRes.data.data);
      } catch (err) {
        console.error('Failed to fetch billing data:', err);
      } finally {
        setLoading(false);
      }
    };

    fetchData();
  }, []);

  const handleCancel = async () => {
    setCanceling(true);
    try {
      await API.post('/subscriptions/cancel');
      setMessage({ type: 'success', text: 'Subscription canceled successfully.' });
      setSubscription(null);
      setShowCancelModal(false);
    } catch (err) {
      setMessage({
        type: 'error',
        text: err.response?.data?.message || 'Failed to cancel subscription.',
      });
    } finally {
      setCanceling(false);
    }
  };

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
        <span>Loading billing info...</span>
      </div>
    );
  }

  return (
    <div className="page-container" id="billing-page">
      <div className="page-header">
        <h1 className="page-title">Billing & Invoices</h1>
        <p className="page-subtitle">Manage your subscription and view payment history</p>
      </div>

      {message.text && (
        <div className={`alert alert-${message.type}`} id="billing-message">
          <span>{message.type === 'success' ? '✓' : '⚠'}</span> {message.text}
        </div>
      )}

      {/* Current Subscription Section */}
      <div className="billing-section">
        <h2 className="section-title">Current Subscription</h2>
        {subscription ? (
          <div className="glass-card glass-card--static billing-subscription" id="current-subscription">
            <div className="billing-sub-grid">
              <div className="billing-info-block">
                <span className="info-label">Plan</span>
                <span className="info-value">{subscription.planId?.name || 'Unknown'}</span>
              </div>
              <div className="billing-info-block">
                <span className="info-label">Status</span>
                <span className="info-value">
                  <span className={`status-dot status-dot--${subscription.status}`} />
                  {subscription.status.charAt(0).toUpperCase() + subscription.status.slice(1)}
                </span>
              </div>
              <div className="billing-info-block">
                <span className="info-label">Monthly Price</span>
                <span className="info-value">${subscription.planId?.price?.toFixed(2)}</span>
              </div>
              <div className="billing-info-block">
                <span className="info-label">Next Billing Date</span>
                <span className="info-value">{formatDate(subscription.currentPeriodEnd)}</span>
              </div>
            </div>
            <div className="billing-actions">
              <button
                className="btn btn-danger"
                onClick={() => setShowCancelModal(true)}
                id="cancel-subscription-btn"
              >
                Cancel Subscription
              </button>
            </div>
          </div>
        ) : (
          <div className="glass-card glass-card--static empty-state" id="no-subscription">
            <p className="empty-text">You don't have an active subscription.</p>
            <button
              className="btn btn-primary"
              onClick={() => navigate('/plans')}
              id="browse-plans-btn"
            >
              Browse Plans
            </button>
          </div>
        )}
      </div>

      {/* Invoice History Section */}
      <div className="billing-section">
        <h2 className="section-title">Invoice History</h2>
        {invoices.length > 0 ? (
          <div className="table-wrapper" id="invoice-table">
            <table className="table">
              <thead>
                <tr>
                  <th>Invoice ID</th>
                  <th>Date</th>
                  <th>Amount</th>
                  <th>Status</th>
                  <th>Download</th>
                </tr>
              </thead>
              <tbody>
                {invoices.map((invoice, idx) => (
                  <InvoiceRow key={invoice._id} invoice={invoice} index={idx} />
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="glass-card glass-card--static empty-state" id="no-invoices">
            <p className="empty-text">No invoices yet. Subscribe to a plan to get started.</p>
          </div>
        )}
      </div>

      {/* Cancel Confirmation Modal */}
      {showCancelModal && (
        <div className="modal-overlay" id="cancel-modal" onClick={() => setShowCancelModal(false)}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()}>
            <h3 className="modal-title">Cancel Subscription?</h3>
            <p className="modal-body">
              Are you sure you want to cancel your subscription? You'll lose access
              to streaming at the end of your current billing period. Your watch
              history and account will be preserved.
            </p>
            <div className="modal-actions">
              <button
                className="btn btn-secondary"
                onClick={() => setShowCancelModal(false)}
                id="cancel-modal-dismiss"
              >
                Keep Subscription
              </button>
              <button
                className="btn btn-danger"
                onClick={handleCancel}
                disabled={canceling}
                id="cancel-modal-confirm"
              >
                {canceling ? 'Canceling...' : 'Yes, Cancel'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Billing;
