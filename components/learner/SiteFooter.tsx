import { LinkedInIcon } from "./icons";

// Structure mirrors res4city-theme footer.html:
// logo | Self-Assessment/Privacy/Cookie/Terms | Our projects | Get in touch.
export default function SiteFooter() {
  return (
    <div className="wrapper-footer">
      <footer className="footer">
        <div className="logo_social_media_container">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/logo.png" alt="BoostMySkills" className="r4c-footer-logo" />
        </div>

        <ul className="footer_items">
          <li className="footer_list_item"><a href="#" className="footer_list_item_link">Self-Assessment</a></li>
          <li className="footer_list_item"><a href="#" className="footer_list_item_link">Privacy Policy</a></li>
          <li className="footer_list_item"><a href="#" className="footer_list_item_link">Cookie Policy</a></li>
          <li className="footer_list_item"><a href="#" className="footer_list_item_link">Terms and Conditions</a></li>
        </ul>

        <ul className="footer_items">
          <li className="footer_list_item"><p className="footer_heading">Our projects</p></li>
          <li className="footer_list_item"><a href="#" className="footer_list_item_link">RES4CITY</a></li>
          <li className="footer_list_item"><a href="#" className="footer_list_item_link">SHERLOCK</a></li>
          <li className="footer_list_item"><a href="#" className="footer_list_item_link">COSS</a></li>
          <li className="footer_list_item"><a href="#" className="footer_list_item_link">RESSKILL</a></li>
          <li className="footer_list_item"><a href="#" className="footer_list_item_link">STREACS</a></li>
        </ul>

        <ul className="footer_items">
          <li className="footer_list_item"><p className="footer_heading">Get in touch</p></li>
          <li className="footer_list_item"><a href="#" className="footer_list_item_link">Contact Us</a></li>
          <li className="footer_list_item"><a href="#" className="footer_list_item_link">About us</a></li>
          <li className="footer_list_item">
            <a href="#" className="social_media_icon" aria-label="LinkedIn"><LinkedInIcon size={24} /></a>
          </li>
        </ul>
      </footer>
    </div>
  );
}
