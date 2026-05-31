import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import './Navbar.css';

const Navbar = () => {
  const { user, isAuthenticated, isAdmin, logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  return (
    <nav className="navbar" id="main-navbar">
      <div className="navbar-inner">
        <Link to="/" className="navbar-brand" id="nav-brand">
          <span className="brand-icon">▶</span>
          <span className="brand-text">NETBILL</span>
        </Link>

        {isAuthenticated && (
          <>
            <div className="navbar-links">
              <Link to="/dashboard" className="nav-link" id="nav-dashboard">
                Dashboard
              </Link>
              <Link to="/plans" className="nav-link" id="nav-plans">
                Plans
              </Link>
              <Link to="/billing" className="nav-link" id="nav-billing">
                Billing
              </Link>
              <Link to="/watch" className="nav-link" id="nav-watch">
                Watch
              </Link>
              {isAdmin && (
                <Link to="/admin" className="nav-link nav-link--admin" id="nav-admin">
                  📊 Analytics
                </Link>
              )}
            </div>

            <div className="navbar-user">
              {isAdmin && (
                <span className="badge badge-admin" id="admin-badge">ADMIN</span>
              )}
              <div className="user-menu">
                <button className="user-menu-trigger" id="user-menu-btn">
                  <span className="user-avatar">
                    {user?.name?.charAt(0)?.toUpperCase() || '?'}
                  </span>
                  <span className="user-name hide-mobile">{user?.name}</span>
                </button>
                <div className="user-dropdown" id="user-dropdown">
                  <div className="dropdown-header">
                    <span className="dropdown-name">{user?.name}</span>
                    <span className="dropdown-email">{user?.email}</span>
                  </div>
                  <div className="dropdown-divider" />
                  <button onClick={handleLogout} className="dropdown-item dropdown-item--danger" id="logout-btn">
                    Sign Out
                  </button>
                </div>
              </div>
            </div>
          </>
        )}

        {!isAuthenticated && (
          <div className="navbar-auth">
            <Link to="/login" className="btn btn-ghost" id="nav-login">
              Sign In
            </Link>
            <Link to="/register" className="btn btn-primary" id="nav-register">
              Get Started
            </Link>
          </div>
        )}
      </div>
    </nav>
  );
};

export default Navbar;
