import { useEffect, useState } from "react";
import { Link, NavLink } from "react-router-dom";
import { House } from "lucide-react";
import { BrandIcon } from "./icons";
import "./marketing-base.css";
import "./marketing-editorial.css";
import "./marketing-refinement.css";
export function MarketingHeader({ signIn }: { signIn: () => void }) {
  const [menu, setMenu] = useState(false);
  useEffect(() => {
    const close = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenu(false);
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, []);
  const link = (to: string, label: string) => (
    <NavLink key={to} to={to} onClick={() => setMenu(false)}>
      {label}
    </NavLink>
  );
  const links = (
    <>
      <span className="colabb-nav-side">
        {link("/hire", "Hire a company")}
        {link("/find-work", "Find work")}
      </span>
      <NavLink
        to="/network"
        className="colabb-home-link"
        aria-label="Home"
        title="Home"
        onClick={() => setMenu(false)}
      >
        <House size={22} aria-hidden="true" />
      </NavLink>
      <span className="colabb-nav-side">
        {link("/providers", "Companies")}
        {link("/how-it-works", "How it works")}
      </span>
    </>
  );
  return (
    <header className="mk-header">
      <div className="mk-header-inner">
        <Link className="mk-brand" to="/" aria-label="Colabb beta, home">
          <img src="/brand/marks/lockup-nav.svg" alt="Colabb" />
          <span className="colabb-beta-mark" aria-hidden="true">
            BETA
          </span>
        </Link>
        <nav className="mk-nav" aria-label="Main navigation">
          {links}
        </nav>
        <div className="mk-header-actions">
          <button className="mk-link" onClick={signIn}>
            Sign in
          </button>
          <Link className="mk-btn mk-primary" to="/jobs/new">
            <BrandIcon name="post-job" size={17} />
            Post a job
          </Link>
          <button
            className="mk-menu-toggle"
            onClick={() => setMenu(!menu)}
            aria-expanded={menu}
            aria-controls="colabb-mobile-menu"
            aria-label={menu ? "Close navigation" : "Open navigation"}
          >
            <BrandIcon name={menu ? "close" : "menu"} size={22} />
          </button>
        </div>
        {menu && (
          <nav
            className="mk-header-menu-mobile"
            id="colabb-mobile-menu"
            aria-label="Mobile navigation"
          >
            {links}
            <Link to="/our-story" onClick={() => setMenu(false)}>
              Our story
            </Link>
            <Link
              className="mk-btn mk-primary"
              to="/jobs/new"
              onClick={() => setMenu(false)}
            >
              Post a job
            </Link>
          </nav>
        )}
      </div>
    </header>
  );
}
export function ColabbFooter({compact=false}:{compact?:boolean}){
 return <footer className={compact?"colabb-footer-compact":"mk-footer"}><div className="mk-footer-inner"><div className="mk-footer-main"><div><Link className="mk-brand" to="/"><img src="/brand/marks/lockup-primary.svg" alt="Colabb"/></Link><p>The working network for solar.<br/>A Sunhub company.</p></div><nav aria-label="Get to work"><h3>Get to work</h3><Link to="/hire">Hire a company</Link><Link to="/find-work">Find work</Link><Link to="/providers">Explore companies</Link><Link to="/services">Browse services &amp; locations</Link><Link to="/claim">Set up your company</Link></nav><nav aria-label="About Colabb"><h3>About Colabb</h3><Link to="/how-it-works">How it works</Link><Link to="/our-story">Our story</Link><Link to="/network">Network &amp; communities</Link><Link to="/how-it-works#mx-messaging-title">Company messaging</Link><Link to="/help/trust">Trust on Colabb</Link></nav><nav aria-label="Support"><h3>Help &amp; information</h3><Link to="/help">Help</Link><Link to="/help/privacy">Privacy</Link><Link to="/help/payments">Agreements & payments</Link><Link to="/help/accessibility">Accessibility</Link></nav></div><div className="mk-footer-bottom"><span>© {new Date().getFullYear()} Colabb · A Sunhub company</span><span>Good work happens in great company.</span></div></div></footer>
}
