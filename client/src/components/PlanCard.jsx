import './PlanCard.css';

const PlanCard = ({ plan, currentPlanId, onSubscribe, loading }) => {
  const isCurrentPlan = currentPlanId === plan._id;
  const isPopular = plan.name === 'Standard';

  return (
    <div
      className={`plan-card ${isPopular ? 'plan-card--popular' : ''} ${isCurrentPlan ? 'plan-card--current' : ''}`}
      id={`plan-card-${plan.name.toLowerCase()}`}
    >
      {isPopular && <div className="plan-card-badge">Most Popular</div>}
      {isCurrentPlan && <div className="plan-card-badge plan-card-badge--current">Current Plan</div>}

      <div className="plan-card-header">
        <h3 className="plan-card-name">{plan.name}</h3>
        <div className="plan-card-price">
          <span className="price-currency">$</span>
          <span className="price-amount">{plan.price}</span>
          <span className="price-period">/mo</span>
        </div>
      </div>

      <div className="plan-card-meta">
        <div className="meta-item">
          <span className="meta-icon">📺</span>
          <span>{plan.maxScreens} {plan.maxScreens === 1 ? 'Screen' : 'Screens'}</span>
        </div>
        <div className="meta-item">
          <span className="meta-icon">📐</span>
          <span>{plan.resolution}</span>
        </div>
      </div>

      <ul className="plan-card-features">
        {plan.features?.map((feature, idx) => (
          <li key={idx} className="feature-item">
            <span className="feature-check">✓</span>
            <span>{feature}</span>
          </li>
        ))}
      </ul>

      <button
        className={`btn btn-lg btn-full ${isPopular ? 'btn-primary' : 'btn-secondary'}`}
        onClick={() => onSubscribe(plan._id)}
        disabled={isCurrentPlan || loading}
        id={`subscribe-btn-${plan.name.toLowerCase()}`}
      >
        {loading ? 'Processing...' : isCurrentPlan ? 'Current Plan' : 'Subscribe'}
      </button>
    </div>
  );
};

export default PlanCard;
