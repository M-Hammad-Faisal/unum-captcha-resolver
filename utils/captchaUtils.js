import config from '../config/constants.js';

class CaptchaUtils {
  constructor() {
    this.recaptchaToken = null;
    this.tokenTimestamp = null;
  }

  async validateRecaptchaToken(token) {
    try {
      if (!token || typeof token !== "string") {
        console.error("Invalid reCAPTCHA token format");
        return false;
      }

      // Basic token format validation (reCAPTCHA tokens are typically long base64-like strings)
      if (token.length < 100) {
        console.error("reCAPTCHA token appears to be too short");
        return false;
      }

      // Check if token contains expected characters
      const tokenPattern = /^[A-Za-z0-9_-]+$/;
      if (!tokenPattern.test(token)) {
        console.error("reCAPTCHA token contains invalid characters");
        return false;
      }

      console.log("reCAPTCHA token validation passed");
      return true;
    } catch (error) {
      console.error("Error validating reCAPTCHA token:", error.message);
      return false;
    }
  }

  async prepareRecaptchaV3Task(pageUrl, siteKey, action = null, minScore = null) {
    try {
      console.log('Preparing enhanced reCAPTCHA v3 task...');
      
      const task = {
        type: 'RecaptchaV3TaskProxyless',
        websiteURL: pageUrl,
        websiteKey: siteKey,
        minScore: minScore || config.RECAPTCHA_MIN_SCORE || 0.7,
        pageAction: action || config.RECAPTCHA_ACTION,
        isEnterprise: false,
        apiDomain: 'www.google.com'
      };
      
      console.log('Enhanced reCAPTCHA v3 task prepared:', {
        type: task.type,
        websiteURL: task.websiteURL,
        websiteKey: task.websiteKey,
        minScore: task.minScore,
        pageAction: task.pageAction,
        isEnterprise: task.isEnterprise,
        apiDomain: task.apiDomain
      });
      
      return task;
      
    } catch (error) {
      console.error('Error preparing reCAPTCHA v3 task:', error.message);
      throw error;
    }
  }

  async storeToken(token) {
    try {
      if (!(await this.validateRecaptchaToken(token))) {
        throw new Error("Invalid reCAPTCHA token provided");
      }

      this.recaptchaToken = token;
      this.tokenTimestamp = Date.now();

      console.log("reCAPTCHA token stored successfully");
      return true;
    } catch (error) {
      throw new Error(`Failed to store reCAPTCHA token: ${error.message}`);
    }
  }

  getStoredToken() {
    return this.recaptchaToken;
  }

  isTokenExpired(maxAgeMinutes = 2) {
    if (!this.tokenTimestamp) {
      return true;
    }

    const currentTime = Date.now();
    const tokenAge = currentTime - this.tokenTimestamp;
    const maxAgeMs = maxAgeMinutes * 60 * 1000;

    return tokenAge > maxAgeMs;
  }



  async waitForTokenInjection(page, maxWaitTime = 10000) {
    try {
      console.log("Waiting for reCAPTCHA token injection...");

      const startTime = Date.now();

      while (Date.now() - startTime < maxWaitTime) {
        const hasToken = await page.evaluate((selector) => {
          const responseElement = document.querySelector(selector);
          return (
            responseElement &&
            responseElement.value &&
            responseElement.value.length > 0
          );
        }, config.SELECTORS.RECAPTCHA_RESPONSE);

        if (hasToken) {
          console.log("reCAPTCHA token injection detected");
          return true;
        }

        await page.waitForTimeout(500); // Check every 500ms
      }

      console.log("Timeout waiting for reCAPTCHA token injection");
      return false;
    } catch (error) {
      console.error("Error waiting for token injection:", error.message);
      return false;
    }
  }



  reset() {
    this.recaptchaToken = null;
    this.tokenTimestamp = null;
    console.log("CaptchaUtils reset completed");
  }

  getTokenInfo() {
    return {
      hasToken: !!this.recaptchaToken,
      tokenLength: this.recaptchaToken ? this.recaptchaToken.length : 0,
      timestamp: this.tokenTimestamp,
      isExpired: this.isTokenExpired(),
    };
  }
}

export default CaptchaUtils;
