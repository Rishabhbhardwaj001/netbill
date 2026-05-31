import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import API from '../api/axios';
import PlanCard from '../components/PlanCard';
import './Plans.css';

const Plans = () => {
  const [plans, setPlans] = useState([]);
  const [currentPlanId, setCurrentPlanId] = useState(null);
  const [currentSubId, setCurrentSubId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [subscribing, setSubscribing] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [proration, setProration] = useState(null);
  const [showProrationModal, setShowProrationModal] = useState(false);
  const [pendingPlanId, setPendingPlanId] = useState(null);
  const navigate = useNavigate();

  useEffect(() => {
    const fetchData = async () => {
      try {
        const [plansRes, subRes] = await Promise.all([
          API.get('/plans'),
          API.get('/subscriptions/current'),
        ]);
        setPlans(plansRes.data.data);
        if (subRes.data.data) {
          setCurrentPlanId(subRes.data.data.planId?._id || subRes.data.data.planId);
          setCurrentSubId(subRes.data.data._id);
        }
      } catch (err) {
        console.error('Failed to fetch plans:', err);
        setError('Failed to load plans. Please try again.');
      } finally {
        setLoading(false);
      }
    };

    fetchData();
  }, []);

  const handleSubscribe = async (planId) => {
    setError('');
    setSuccess('');

    // If user already has a subscription, this is an upgrade/downgrade
    if (currentPlanId && currentPlanId !== planId) {
      await previewPlanChange(planId);
      return;
    }

    // New subscription
    setSubscribing(true);
    try {
      const res = await API.post('/subscriptions/checkout', { planId });

      if (res.data.data?.sessionUrl) {
        window.location.href = res.data.data.sessionUrl;
        return;
      }

      setSuccess('🎉 Subscription activated successfully!');
      setCurrentPlanId(planId);
      setTimeout(() => navigate('/dashboard'), 1500);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to subscribe. Please try again.');
    } finally {
      setSubscribing(false);
    }
  };

  const previewPlanChange = async (newPlanId) => {
    setError('');
    try {
      const res = await API.post('/subscriptions/preview-change', { newPlanId });
      setProration(res.data.data);
      setPendingPlanId(newPlanId);
      setShowProrationModal(true);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to preview plan change.');
    }
  };

  const confirmPlanChange = async () => {
    setSubscribing(true);
    setError('');
    try {
      const res = await API.post('/subscriptions/change-plan', {
        newPlanId: pendingPlanId,
      });
      setSuccess(res.data.message);
      setCurrentPlanId(pendingPlanId);
      setShowProrationModal(false);
      setProration(null);
      setPendingPlanId(null);
      setTimeout(() => navigate('/dashboard'), 2000);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to change plan.');
    } finally {
      setSubscribing(false);
    }
  };

  if (loading) {
    return (
      <div className="loading-screen">
        <div className="spinner" />
        <span>Loading plans...</span>
      </div>
    );
  }

  return (
    <div className="page-container" id="plans-page">
      <div className="page-header text-center">
        <h1 className="page-title">Choose Your Plan</h1>
        <p className="page-subtitle">
          {currentPlanId
            ? 'Upgrade or downgrade your plan with prorated billing'
            : 'Pick the perfect plan for your entertainment needs'}
        </p>
      </div>

      {error && (
        <div className="alert alert-error" id="plans-error">
          <span>⚠</span> {error}
        </div>
      )}

      {success && (
        <div className="alert alert-success" id="plans-success">
          <span>✓</span> {success}
        </div>
      )}

      <div className="plans-grid">
        {plans.map((plan) => (
          <PlanCard
            key={plan._id}
            plan={plan}
            currentPlanId={currentPlanId}
            onSubscribe={handleSubscribe}
            loading={subscribing}
          />
        ))}
      </div>

      <div className="plans-footer">
        <p className="text-secondary text-sm text-center">
          All plans include unlimited access to our entire library. Cancel anytime.
          {currentPlanId && ' Upgrades and downgrades are prorated based on remaining days.'}
        </p>
      </div>

      {/* Proration Confirmation Modal */}
      {showProrationModal && proration && (
        <div
          className="modal-overlay"
          id="proration-modal"
          onClick={() => setShowProrationModal(false)}
        >
          <div className="modal-content modal-content--wide" onClick={(e) => e.stopPropagation()}>
            <h3 className="modal-title">
              {proration.proration.isUpgrade ? '⬆ Upgrade' : '⬇ Downgrade'} Plan
            </h3>

            <div className="proration-summary">
              <div className="proration-plans">
                <div className="proration-plan proration-plan--old">
                  <span className="proration-label">Current</span>
                  <span className="proration-name">{proration.currentPlan.name}</span>
                  <span className="proration-price">${proration.currentPlan.price}/mo</span>
                </div>
                <div className="proration-arrow">→</div>
                <div className="proration-plan proration-plan--new">
                  <span className="proration-label">New</span>
                  <span className="proration-name">{proration.newPlan.name}</span>
                  <span className="proration-price">${proration.newPlan.price}/mo</span>
                </div>
              </div>

              <div className="proration-details">
                <div className="proration-row">
                  <span>Days remaining in cycle</span>
                  <span>{proration.proration.daysRemaining} of {proration.proration.totalDays}</span>
                </div>
                <div className="proration-row">
                  <span>Price difference</span>
                  <span className={proration.proration.isUpgrade ? 'text-danger' : 'text-success'}>
                    {proration.proration.isUpgrade ? '+' : '-'}${Math.abs(proration.proration.priceDifference).toFixed(2)}/mo
                  </span>
                </div>
                <div className="proration-row proration-row--total">
                  <span>{proration.proration.isUpgrade ? 'Prorated charge' : 'Prorated credit'}</span>
                  <span className={proration.proration.isUpgrade ? 'text-danger' : 'text-success'}>
                    ${Math.abs(proration.proration.proratedAmount).toFixed(2)}
                  </span>
                </div>
              </div>

              <p className="proration-formula">
                <strong>Formula:</strong> ({proration.proration.daysRemaining} ÷ {proration.proration.totalDays}) × ${Math.abs(proration.proration.priceDifference).toFixed(2)} = ${Math.abs(proration.proration.proratedAmount).toFixed(2)}
              </p>
            </div>

            <div className="modal-actions">
              <button
                className="btn btn-secondary"
                onClick={() => setShowProrationModal(false)}
                id="proration-cancel"
              >
                Cancel
              </button>
              <button
                className="btn btn-primary"
                onClick={confirmPlanChange}
                disabled={subscribing}
                id="proration-confirm"
              >
                {subscribing
                  ? 'Processing...'
                  : `Confirm ${proration.proration.isUpgrade ? 'Upgrade' : 'Downgrade'}`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Plans;
