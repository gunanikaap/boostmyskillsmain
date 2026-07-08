import Link from "next/link";

export default function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="container footer-grid">
        <div>
          <div className="footer-brand">
            bo<span style={{ color: "var(--green)" }}>o</span>st my ski
            <span style={{ color: "#6d5ae6" }}>ll</span>s
          </div>
          <p className="footer-note">
            Fully funded courses to become a leader in sustainability.
          </p>
        </div>

        <div>
          <h4>&nbsp;</h4>
          <ul>
            <li><a href="#">Self-Assessment</a></li>
            <li><a href="#">Privacy Policy</a></li>
            <li><a href="#">Cookie Policy</a></li>
            <li><a href="#">Terms and Conditions</a></li>
          </ul>
        </div>

        <div>
          <h4>Our projects</h4>
          <ul>
            <li><a href="#">RES4CITY</a></li>
            <li><a href="#">SHERLOCK</a></li>
            <li><a href="#">COSS</a></li>
            <li><a href="#">RESSKILL</a></li>
            <li><a href="#">STREACS</a></li>
          </ul>
        </div>

        <div>
          <h4>Get in touch</h4>
          <ul>
            <li><a href="#">Contact Us</a></li>
            <li><a href="#">About us</a></li>
            <li><Link href="/courses">Catalogue</Link></li>
          </ul>
        </div>
      </div>
    </footer>
  );
}
