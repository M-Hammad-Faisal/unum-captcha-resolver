export default {
  LOGIN_URL: "https://unumdentalpwp.skygenusasystems.com/PWP/Landing",

  SELECTORS: {
    USERNAME_INPUT: 'input[name="UserName"]',
    PASSWORD_INPUT: 'input[name="Password"]',
    LOGIN_SUBMIT_BUTTON: "button#LoginBlockButton",
    RECAPTCHA_RESPONSE: 'textarea[name="g-recaptcha-response"]',
    SEND_CODE_BUTTON: "button#verifyYourIdentityVerifyButton",
    VERIFICATION_CODE_INPUT: 'input[type="text"][placeholder*="code"], input[name*="code"], input[id*="code"]',
  },

  TIMEOUTS: {
    PAGE_LOAD_WAIT: 3000,
    ELEMENT_WAIT: 10000,
    API_RESPONSE_TIMEOUT: 10000,
    VERIFICATION_INPUT_WAIT: 15000,
    CAPTCHA_POLLING_INTERVAL: 2000,
    MAX_CAPTCHA_POLLING_ATTEMPTS: 60,
  },

  CAPTCHA: {
    DEFAULT_MIN_SCORE: 0.9,
    API_ENDPOINTS: {
      CREATE_TASK: 'https://2captcha.com/createTask',
      GET_RESULT: 'https://2captcha.com/getTaskResult',
    },
  },

  API_PATHS: {
    SEND_CODE: '/Multifactor/SendCode',
  },

  ERROR_PATTERNS: {
    RECAPTCHA_INVALID: ['Recaptcha_Is_Not_Valid', 'recaptcha', 'not valid'],
  },
};
