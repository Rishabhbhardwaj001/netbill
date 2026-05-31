import { useState } from 'react';
import API from '../api/axios';
import './SessionManager.css';

const SessionManager = ({ sessions, maxScreens, onSessionKicked }) => {
  const [kicking, setKicking] = useState(null);
  const [error, setError] = useState('');

  const handleKick = async (sessionId) => {
    setKicking(sessionId);
    setError('');

    try {
      await API.post('/sessions/kick', { sessionId });
      onSessionKicked(sessionId);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to kick session');
    } finally {
      setKicking(null);
    }
  };

  return (
    <div className="session-manager" id="session-manager">
      <div className="session-manager-header">
        <h3 className="session-manager-title">Active Screens</h3>
        <span className="session-counter">
          <span className={`counter-number ${sessions.length >= maxScreens ? 'counter--full' : ''}`}>
            {sessions.length}
          </span>
          <span className="counter-separator">/</span>
          <span className="counter-max">{maxScreens}</span>
        </span>
      </div>

      {error && (
        <div className="alert alert-error" style={{ marginBottom: 'var(--space-4)' }}>
          <span>⚠</span> {error}
        </div>
      )}

      {sessions.length === 0 ? (
        <div className="session-empty">
          <span className="session-empty-icon">📺</span>
          <p>No active streams</p>
        </div>
      ) : (
        <div className="session-list">
          {sessions.map((sessionId, idx) => (
            <div key={sessionId} className="session-item" id={`session-${idx}`}>
              <div className="session-info">
                <span className="session-device-icon">
                  {idx === 0 ? '💻' : idx === 1 ? '📱' : idx === 2 ? '📺' : '🖥️'}
                </span>
                <div className="session-details">
                  <span className="session-label">
                    Screen {idx + 1}
                  </span>
                  <span className="session-id">
                    {sessionId.slice(0, 8)}...
                  </span>
                </div>
                <div className="session-status">
                  <span className="status-dot status-dot--active" />
                  <span className="session-status-text">Streaming</span>
                </div>
              </div>
              <button
                className="btn-kick"
                onClick={() => handleKick(sessionId)}
                disabled={kicking === sessionId}
                title="Remove this session to free up a screen slot"
                id={`kick-btn-${idx}`}
              >
                {kicking === sessionId ? '...' : '✕'}
              </button>
            </div>
          ))}
        </div>
      )}

      {sessions.length >= maxScreens && (
        <div className="session-limit-notice">
          <span className="limit-icon">⚠️</span>
          <p>
            Screen limit reached. Kick an existing session to free up a slot
            and start watching on this device.
          </p>
        </div>
      )}
    </div>
  );
};

export default SessionManager;
