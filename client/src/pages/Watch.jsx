import { useState, useEffect, useRef, useCallback } from 'react';
import { Link } from 'react-router-dom';
import API from '../api/axios';
import SessionManager from '../components/SessionManager';
import './Watch.css';

const Watch = () => {
  const [access, setAccess] = useState(null);
  const [loading, setLoading] = useState(true);
  const [playing, setPlaying] = useState(false);
  const [starting, setStarting] = useState(false);
  const [sessions, setSessions] = useState([]);
  const [maxScreens, setMaxScreens] = useState(1);
  const currentSessionId = useRef(null);

  useEffect(() => {
    checkAccess();
    fetchSessions();
    return () => {
      // Cleanup: release session on unmount
      releaseSession();
    };
  }, []);

  // Auto-release session when the tab/window is closed
  useEffect(() => {
    const handleBeforeUnload = () => {
      if (currentSessionId.current) {
        // Use sendBeacon for reliable fire-and-forget on tab close
        const token = localStorage.getItem('token');
        navigator.sendBeacon(
          'http://localhost:5000/api/sessions/stop',
          new Blob(
            [JSON.stringify({ sessionId: currentSessionId.current })],
            { type: 'application/json' }
          )
        );
      }
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, []);

  const checkAccess = async () => {
    setLoading(true);
    try {
      const res = await API.get('/subscriptions/check-access');
      setAccess(res.data.data);
    } catch (err) {
      setAccess({ hasAccess: false, reason: 'Failed to verify subscription' });
    } finally {
      setLoading(false);
    }
  };

  const fetchSessions = async () => {
    try {
      const res = await API.get('/sessions/active');
      setSessions(res.data.data.sessionIds || []);
      setMaxScreens(res.data.data.maxScreens || 1);
    } catch (err) {
      console.error('Failed to fetch sessions:', err);
    }
  };

  const handlePlay = async () => {
    if (!access?.hasAccess) return;

    setStarting(true);
    try {
      const res = await API.post('/sessions/start');
      if (res.data.success) {
        currentSessionId.current = res.data.data.sessionId;
        setPlaying(true);
        setSessions((prev) => [...prev, res.data.data.sessionId]);
      }
    } catch (err) {
      if (err.response?.status === 429) {
        // Screen limit reached — refresh session data
        await fetchSessions();
        setAccess((prev) => ({
          ...prev,
          hasAccess: false,
          reason: err.response.data.message,
        }));
      } else {
        setAccess((prev) => ({
          ...prev,
          hasAccess: false,
          reason: err.response?.data?.message || 'Failed to start session',
        }));
      }
    } finally {
      setStarting(false);
    }
  };

  const releaseSession = useCallback(async () => {
    if (currentSessionId.current) {
      try {
        await API.post('/sessions/stop', {
          sessionId: currentSessionId.current,
        });
        setSessions((prev) =>
          prev.filter((id) => id !== currentSessionId.current)
        );
      } catch (err) {
        console.error('Failed to stop session:', err);
      }
      currentSessionId.current = null;
    }
  }, []);

  const handleStop = async () => {
    setPlaying(false);
    await releaseSession();
    await checkAccess();
  };

  const handleSessionKicked = async (kickedId) => {
    setSessions((prev) => prev.filter((id) => id !== kickedId));
    // If we kicked a session and were denied, re-check access
    if (!access?.hasAccess) {
      await checkAccess();
    }
  };

  if (loading) {
    return (
      <div className="loading-screen">
        <div className="spinner" />
        <span>Checking access...</span>
      </div>
    );
  }

  return (
    <div className="page-container" id="watch-page">
      <div className="page-header">
        <h1 className="page-title">Watch</h1>
        <p className="page-subtitle">Your personal streaming experience</p>
      </div>
      <div className="player-container">
        {/* Video Player */}
        <div className={`player-wrapper ${playing ? 'player--playing' : ''}`} id="video-player">
          {!playing ? (
            <div className="player-poster">
              <div className="poster-gradient" />
              <div className="poster-content">
                <span className="poster-badge">NETBILL ORIGINAL</span>
                <h2 className="poster-title">The Subscription</h2>
                <p className="poster-desc">
                  A thrilling tale of billing cycles, concurrent streams, and
                  the middleware that stands between you and your content.
                </p>
                {access?.hasAccess ? (
                  <button
                    className="play-button"
                    onClick={handlePlay}
                    disabled={starting}
                    id="play-btn"
                  >
                    <span className="play-icon">▶</span>
                    <span>{starting ? 'Connecting...' : 'Play'}</span>
                  </button>
                ) : (
                  <div className="access-denied" id="access-denied">
                    <div className="denied-icon">🔒</div>
                    <h3 className="denied-title">Access Denied</h3>
                    <p className="denied-reason">{access?.reason}</p>
                    {access?.reason?.includes('Screen limit') ? (
                      <p className="denied-hint">
                        Kick an active session below to free up a slot.
                      </p>
                    ) : (
                      <Link to="/plans" className="btn btn-primary mt-4">
                        Subscribe to Watch
                      </Link>
                    )}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="player-active">
              <div className="player-screen">
                <div className="player-animation">
                  {[...Array(5)].map((_, i) => (
                    <div key={i} className="wave-bar" />
                  ))}
                </div>
                <p className="playing-text">Now Streaming</p>
                <p className="playing-subtitle">The Subscription — S1 E1</p>
                <p className="playing-session">
                  Session: {currentSessionId.current?.slice(0, 8)}...
                </p>
              </div>
              <div className="player-controls">
                <div className="progress-bar">
                  <div className="progress-fill" />
                </div>
                <div className="controls-row">
                  <button
                    className="control-btn"
                    onClick={handleStop}
                    id="stop-btn"
                  >
                    ⏹ Stop
                  </button>
                  <span className="control-time">12:34 / 45:00</span>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Side Panel */}
        <div className="watch-side-panel">
          {/* Access Control Status */}
          <div className="glass-card glass-card--static access-panel" id="access-panel">
            <h3 className="access-panel-title">Access Control Status</h3>
            <div className="access-checks">
              <div className={`access-check ${access?.hasAccess || playing ? 'check--pass' : 'check--fail'}`}>
                <span className="check-icon">{access?.hasAccess || playing ? '✓' : '✗'}</span>
                <div>
                  <span className="check-label">Subscription Active</span>
                  <span className="check-detail">
                    {access?.hasAccess || playing
                      ? `${access?.plan || 'Active'} plan verified`
                      : access?.reason}
                  </span>
                </div>
              </div>
              {(access?.hasAccess || playing) && (
                <>
                  <div className="access-check check--pass">
                    <span className="check-icon">✓</span>
                    <div>
                      <span className="check-label">Billing Period Valid</span>
                      <span className="check-detail">
                        Expires:{' '}
                        {access?.periodEnd
                          ? new Date(access.periodEnd).toLocaleDateString()
                          : 'N/A'}
                      </span>
                    </div>
                  </div>
                  <div className={`access-check ${sessions.length < maxScreens || playing ? 'check--pass' : 'check--fail'}`}>
                    <span className="check-icon">
                      {sessions.length < maxScreens || playing ? '✓' : '✗'}
                    </span>
                    <div>
                      <span className="check-label">Screen Limit</span>
                      <span className="check-detail">
                        {sessions.length}/{maxScreens} screens in use
                      </span>
                    </div>
                  </div>
                </>
              )}
            </div>
            <p className="access-note">
              The <strong>Check Middleware</strong> verifies subscription
              status, billing period, and screen limits. Sessions use{' '}
              <strong>atomic MongoDB operations</strong> to prevent race conditions.
            </p>
          </div>

          {/* Session Manager */}
          <div className="glass-card glass-card--static" id="session-panel">
            <SessionManager
              sessions={sessions}
              maxScreens={maxScreens}
              onSessionKicked={handleSessionKicked}
            />
          </div>
        </div>
      </div>
    </div>
  );
};

export default Watch;
