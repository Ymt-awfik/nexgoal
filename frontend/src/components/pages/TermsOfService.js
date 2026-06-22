import React from 'react';
import { Link } from 'react-router-dom';
import usePageTitle from '../../hooks/usePageTitle';
import '../../styles/Legal.css';

export default function TermsOfService() {
  usePageTitle('Terms of Service');
  return (
    <div className="legal-page">
      <div className="legal-inner">
        <div className="legal-header">
          <Link to="/" className="legal-back">← Back to Home</Link>
          <h1>Terms of Service</h1>
          <p className="legal-updated">Last updated: April 2026</p>
        </div>

        <div className="legal-body">
          <section>
            <h2>1. Acceptance of Terms</h2>
            <p>By accessing or using Football Analytics ("the Service"), you agree to be bound by these Terms of Service. If you do not agree to these terms, please do not use the Service.</p>
          </section>

          <section>
            <h2>2. Description of Service</h2>
            <p>Football Analytics provides live football scores, statistics, AI-powered match predictions, team and player analytics, and related tools. The Service is provided for informational and entertainment purposes only.</p>
          </section>

          <section>
            <h2>3. User Accounts</h2>
            <p>To access certain features you must register for an account. You are responsible for:</p>
            <ul>
              <li>Maintaining the confidentiality of your password</li>
              <li>All activity that occurs under your account</li>
              <li>Providing accurate and complete registration information</li>
            </ul>
            <p>You must be at least 13 years old to create an account.</p>
          </section>

          <section>
            <h2>4. AI Predictions Disclaimer</h2>
            <p>All match predictions, team strength scores, and AI-generated analytics are produced by machine learning models and are <strong>for informational purposes only</strong>. They do not constitute gambling advice. We make no guarantees about the accuracy of any prediction. Past accuracy is not indicative of future results.</p>
          </section>

          <section>
            <h2>5. Acceptable Use</h2>
            <p>You agree not to:</p>
            <ul>
              <li>Use the Service for any unlawful purpose</li>
              <li>Attempt to gain unauthorised access to any part of the Service</li>
              <li>Scrape or bulk-download data from the Service</li>
              <li>Use the Service to distribute spam or malicious content</li>
              <li>Impersonate any person or entity</li>
            </ul>
          </section>

          <section>
            <h2>6. Intellectual Property</h2>
            <p>All content on the Service, including AI models, designs, and code, is the property of Football Analytics. Team logos and league emblems remain the property of their respective owners and are used for informational purposes under fair use.</p>
          </section>

          <section>
            <h2>7. Data & Privacy</h2>
            <p>Your use of the Service is also governed by our <Link to="/privacy">Privacy Policy</Link>, which is incorporated into these Terms by reference.</p>
          </section>

          <section>
            <h2>8. Limitation of Liability</h2>
            <p>The Service is provided "as is" without warranties of any kind. We shall not be liable for any indirect, incidental, or consequential damages arising from your use of the Service.</p>
          </section>

          <section>
            <h2>9. Changes to Terms</h2>
            <p>We reserve the right to modify these Terms at any time. Continued use of the Service after changes constitutes acceptance of the new Terms.</p>
          </section>

          <section>
            <h2>10. Contact</h2>
            <p>For questions about these Terms, please contact us through the platform.</p>
          </section>
        </div>
      </div>
    </div>
  );
}
