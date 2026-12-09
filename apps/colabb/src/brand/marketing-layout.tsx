import { Link } from "react-router-dom";
import "./marketing-base.css";
import "./marketing-editorial.css";
import "./marketing-refinement.css";

export function ColabbFooter({compact=false}:{compact?:boolean}){
 return <footer className={compact?"colabb-footer-compact":"mk-footer"}><div className="mk-footer-inner"><div className="mk-footer-main"><div><Link className="mk-brand" to="/"><img src="/brand/marks/lockup-primary.svg" alt="Colabb"/></Link><p>The working network for solar.<br/>A Sunhub company.</p></div><nav aria-label="Get to work"><h3>Get to work</h3><Link to="/hire">Hire a company</Link><Link to="/find-work">Find work</Link><Link to="/providers">Explore companies</Link><Link to="/services">Browse services &amp; locations</Link><Link to="/claim">Set up your company</Link></nav><nav aria-label="About Colabb"><h3>About Colabb</h3><Link to="/how-it-works">How it works</Link><Link to="/our-story">Our story</Link><Link to="/network">Network &amp; communities</Link><Link to="/how-it-works#mx-messaging-title">Company messaging</Link><Link to="/help/trust">Trust on Colabb</Link></nav><nav aria-label="Support"><h3>Help &amp; information</h3><Link to="/help">Help</Link><Link to="/help/privacy">Privacy</Link><Link to="/help/payments">Agreements & payments</Link><Link to="/help/accessibility">Accessibility</Link></nav></div><div className="mk-footer-bottom"><span>© {new Date().getFullYear()} Colabb · A Sunhub company</span><span>Good work happens in great company.</span></div></div></footer>
}
