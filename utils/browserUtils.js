import {chromium} from 'playwright';
import constants from '../config/constants.js';

const {SELECTORS, TIMEOUTS} = constants;

// Setup browser with proper configuration
async function setupBrowser() {
    const browser = await chromium.launch({
        headless: false,
        args: [
            '--no-sandbox',
            '--disable-setuid-sandbox',
            '--disable-dev-shm-usage',
            '--disable-accelerated-2d-canvas',
            '--no-first-run',
            '--no-zygote',
            '--disable-gpu'
        ]
    });

    return browser;
}

// Perform login with username and password
async function performLogin(page, username, password) {
    try {
        console.log('🔐 Filling login credentials...');

        // Wait for and fill username
        await page.waitForSelector(SELECTORS.USERNAME_INPUT, {timeout: TIMEOUTS.ELEMENT_WAIT});
        await page.fill(SELECTORS.USERNAME_INPUT, username);

        // Wait for and fill password
        await page.waitForSelector(SELECTORS.PASSWORD_INPUT, {timeout: TIMEOUTS.ELEMENT_WAIT});
        await page.fill(SELECTORS.PASSWORD_INPUT, password);

        // Click login button
        await page.waitForSelector(SELECTORS.LOGIN_SUBMIT_BUTTON, {timeout: TIMEOUTS.ELEMENT_WAIT});
        await page.click(SELECTORS.LOGIN_SUBMIT_BUTTON);

        // Wait for navigation
        await page.waitForNavigation({waitUntil: 'networkidle', timeout: 15000});

        return {success: true};

    } catch (error) {
        return {success: false, error: error.message};
    }
}

// Extract reCAPTCHA sitekey and additional parameters from the page
async function extractSitekey(page) {
    try {
        console.log('🔍 Extracting reCAPTCHA sitekey and parameters...');

        const result = await page.evaluate(() => {
            const params = {
                sitekey: null,
                pageAction: null,
                isEnterprise: false,
                apiDomain: null
            };

            // Method 1: Check reCAPTCHA clients
            if (typeof (___grecaptcha_cfg) !== 'undefined') {
                const clients = Object.entries(___grecaptcha_cfg.clients);
                for (const [cid, client] of clients) {
                    const objects = Object.entries(client).filter(([_, value]) => value && typeof value === 'object');

                    for (const [toplevelKey, toplevel] of objects) {
                        const found = Object.entries(toplevel).find(([_, value]) => (
                            value && typeof value === 'object' && 'sitekey' in value && 'size' in value
                        ));

                        if (found) {
                            const [sublevelKey, sublevel] = found;
                            if (sublevel.sitekey && sublevel.sitekey.startsWith('6L')) {
                                params.sitekey = sublevel.sitekey;
                                return params;
                            }
                        }
                    }
                }
            }

            // Method 2: Look for data-sitekey attribute
            const elements = document.querySelectorAll('[data-sitekey]');
            for (const element of elements) {
                const key = element.getAttribute('data-sitekey');
                const action = element.getAttribute('data-action');
                if (key && key.startsWith('6L')) {
                    params.sitekey = key;
                    if (action) params.pageAction = action;
                    return params;
                }
            }

            // Method 3: Look in script tags
            const scripts = document.querySelectorAll('script');
            for (const script of scripts) {
                const content = script.textContent || script.innerHTML;
                const patterns = [
                    /['"](6L[a-zA-Z0-9_-]{38,40})['"]/,
                    /sitekey['":\s]*['"](6L[a-zA-Z0-9_-]{38,40})['"]/,
                ];

                for (const pattern of patterns) {
                    const match = content.match(pattern);
                    if (match) {
                        params.sitekey = match[1];

                        // Look for action in the same script
                        const actionMatch = content.match(/action['":\s]*['"]([\w-]+)['"]/i);
                        if (actionMatch) {
                            params.pageAction = actionMatch[1];
                        }
                        return params;
                    }
                }
            }

            return params;
        });

        if (result.sitekey) {
            console.log(`✅ Sitekey extracted: ${result.sitekey}`);
            if (result.pageAction) {
                console.log(`✅ Page action extracted: ${result.pageAction}`);
            }
            return result;
        } else {
            throw new Error('Could not extract reCAPTCHA sitekey');
        }

    } catch (error) {
        console.error('❌ Error extracting sitekey:', error.message);
        throw error;
    }
}

// Inject reCAPTCHA token into the page
async function injectRecaptchaToken(page, token) {
    try {
        console.log('💉 Injecting reCAPTCHA token...');

        const result = await page.evaluate((token) => {
            // Find and fill the reCAPTCHA response textarea
            const responseTextarea = document.querySelector('textarea[name="g-recaptcha-response"]');
            if (responseTextarea) {
                responseTextarea.value = token;
                responseTextarea.style.display = 'block';

                // Trigger change event
                const event = new Event('change', { bubbles: true });
                responseTextarea.dispatchEvent(event);

                return { success: true, method: 'textarea' };
            }

            // Set in window.grecaptcha if available
            if (window.grecaptcha) {
                window.grecaptcha.getResponse = () => token;
                return { success: true, method: 'grecaptcha' };
            }

            return { success: false, error: 'No injection method found' };
        }, token);

        if (result.success) {
            console.log(`✅ Token injected successfully using ${result.method}`);
            return result;
        } else {
            throw new Error(result.error);
        }

    } catch (error) {
        console.error('❌ Error injecting token:', error.message);
        return { success: false, error: error.message };
    }
}

// Intercept SendCode API calls
async function interceptSendCodeAPI(page) {
    console.log('🎯 Setting up SendCode API interception...');

    // This function just sets up the listener, the actual interception
    // is handled in the main function where the response is processed
    return { success: true };
}

export {
    setupBrowser,
    performLogin,
    extractSitekey,
    injectRecaptchaToken,
    interceptSendCodeAPI
};
