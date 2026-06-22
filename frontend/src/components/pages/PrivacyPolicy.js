import React from 'react';
import { Link } from 'react-router-dom';
import usePageTitle from '../../hooks/usePageTitle';
import '../../styles/Legal.css';

export default function PrivacyPolicy() {
  usePageTitle('Privacy Policy');
  return (
    <div className="legal-page">
      <div className="legal-inner">
        <div className="legal-header">
          <Link to="/" className="legal-back">← Back to Home</Link>
          <h1>Privacy Policy</h1>
          <p className="legal-updated">Last updated: April 2026</p>
        </div>

        <div className="legal-body">
          <section>
            <h2>1. Information We Collect</h2>
            <p>When you create an account we collect:</p>
            <ul>
              <li><strong>Email address</strong> — used for account identification and login</li>
              <li><strong>Full name</strong> — displayed in your profile and leaderboard</li>
              <li><strong>Password</strong> — stored as a secure bcrypt hash, never in plain text</li>
            </ul>
            <p>When you use the Service we also collect:</p>
            <ul>
              <li>Your favourite teams and notification preferences</li>
              <li>Basic usage data (pages visited) stored in server logs</li>
            </ul>
          </section>

          <section>
            <h2>2. How We Use Your Information</h2>
            <p>We use your information to:</p>
            <ul>
              <li>Authenticate you and maintain your session</li>
              <li>Send match notifications for your favourite teams (only if enabled)</li>
              <li>Display your prediction history and leaderboard position</li>
              <li>Improve the Service and AI models (using aggregated, anonymised data only)</li>
            </ul>
            <p>We do <strong>not</strong> sell your data to third parties. We do <strong>not</strong> use your data for advertising.</p>
          </section>

          <section>
            <h2>3. Cookies</h2>
            <p>We use the following cookies:</p>
            <ul>
              <li><strong>Authentication token</strong> — stored in localStorage to keep you logged in (essential)</li>
              <li><strong>Cookie consent preference</strong> — stored in localStorage to remember your choice</li>
            </ul>
            <p>We do not use tracking, analytics, or advertising cookies.</p>
          </section>

          <section>
            <h2>4. Data Retention</h2>
            <p>Your account data is retained for as long as your account is active. You may request deletion of your account and all associated data at any time by contacting us through the platform.</p>
          </section>

          <section>
            <h2>5. Data Security</h2>
            <p>We take reasonable technical measures to protect your data, including:</p>
            <ul>
              <li>Passwords hashed with bcrypt (cost factor 12)</li>
              <li>JWT tokens with expiry for session management</li>
              <li>HTTPS encryption in transit</li>
              <li>Rate limiting to prevent brute-force attacks</li>
            </ul>
          </section>

          <section>
            <h2>6. Third-Party Services</h2>
            <p>We use the following third-party services:</p>
            <ul>
              <li><strong>API-Football (api-sports.io)</strong> — provides live scores and football data. Their privacy policy applies to data fetched from their service.</li>
            </ul>
          </section>

          <section>
            <h2>7. Your Rights</h2>
            <p>You have the right to:</p>
            <ul>
              <li>Access the personal data we hold about you</li>
              <li>Correct inaccurate data via your Profile page</li>
              <li>Request deletion of your account and data</li>
              <li>Withdraw consent for notifications at any time via Notification Settings</li>
            </ul>
          </section>

          <section>
            <h2>8. Children's Privacy</h2>
            <p>The Service is not directed at children under 13. We do not knowingly collect personal data from children under 13.</p>
          </section>

          <section>
            <h2>9. Changes to This Policy</h2>
            <p>We may update this policy from time to time. We will update the "last updated" date at the top of this page.</p>
          </section>

          <section>
            <h2>10. Contact</h2>
            <p>For privacy-related requests or questions, please contact us through the platform. For your rights under GDPR or similar regulations, we aim to respond within 30 days.</p>
          </section>
        </div>
      </div>
    </div>
  );
}
