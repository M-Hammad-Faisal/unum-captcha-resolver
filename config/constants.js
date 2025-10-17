export default {
  // Target URLs
  LOGIN_URL: "https://unumdentalpwp.skygenusasystems.com/PWP/Landing",

  // reCAPTCHA Configuration
  RECAPTCHA_SITE_KEY: "6Lc-BYUhAAAAAD4a2cmWakddNiajV9Zput2R8_Dy",
  RECAPTCHA_ACTION: "verifyYourIdentity",
  RECAPTCHA_MIN_SCORE: 0.7, // Higher score for better validation

  // Retry and Timeout Configuration
  MAX_RETRIES: 3,
  CAPTCHA_TIMEOUT: 60000, // 60 seconds in milliseconds
  MAX_POLLING_ATTEMPTS: 50,
  POLLING_INTERVAL: 1000, // 1 second

  // Browser Configuration
  BROWSER_HEADLESS: false,
  PAGE_TIMEOUT: 300000, // 5 minutes

  // All Selectors
  SELECTORS: {
    // Login Form
    USERNAME_INPUT: 'input[name="UserName"]',
    PASSWORD_INPUT: 'input[name="Password"]',
    LOGIN_SUBMIT_BUTTON: "button#LoginBlockButton",

    // MFA Page
    RECAPTCHA_CONTAINER: "wbx-recaptcha",
    RECAPTCHA_RESPONSE: 'textarea[name="g-recaptcha-response"]',
    SEND_CODE_BUTTON: "button#verifyYourIdentityVerifyButton",
  },

  // API Configuration
  API_KEY: process.env.CAPTCHA_API_KEY,
  API_BASE_URL: "https://api.2captcha.com",
  
  // Debug environment variables
  _DEBUG_ENV: {
    CAPTCHA_API_KEY: process.env.CAPTCHA_API_KEY,
    NODE_ENV: process.env.NODE_ENV,
    envKeys: Object.keys(process.env).filter(key => key.includes('CAPTCHA'))
  },
  SOLVE_TIMEOUT: 120000, // 2 minutes

  // Timeouts and Delays
  TIMEOUTS: {
    PAGE_LOAD: 30000,
    ELEMENT_WAIT: 10000,
    CAPTCHA_SOLVE: 120000,
    POLLING_INTERVAL: 3000,
    RETRY_DELAY: 5000,
  },
};
