import dotenv from 'dotenv';
import {
    extractSitekey,
    injectRecaptchaToken,
    interceptSendCodeAPI,
    performLogin,
    setupBrowser
} from './utils/browserUtils.js';
import {pollCaptchaResult, submitCaptcha} from './utils/captchaUtils.js';
import constants from './config/constants.js';

dotenv.config();

const {LOGIN_URL, SELECTORS, TIMEOUTS, CAPTCHA, API_PATHS, ERROR_PATTERNS} = constants;

async function main() {
    let browser = null;
    let page = null;

    try {
        console.log('🚀 Starting UNUM captcha resolver...');

        browser = await setupBrowser();
        page = await browser.newPage();

        console.log('🌐 Navigating to login page...');
        await page.goto(LOGIN_URL, {waitUntil: 'networkidle'});

        const loginResult = await performLogin(page, process.env.UNUM_USERNAME, process.env.UNUM_PASSWORD);
        if (!loginResult.success) {
            throw new Error(`Login failed: ${loginResult.error}`);
        }
        console.log('✅ Login successful');

        await new Promise(resolve => setTimeout(resolve, TIMEOUTS.PAGE_LOAD_WAIT));

        const recaptchaParams = await extractSitekey(page);
        if (!recaptchaParams || !recaptchaParams.sitekey) {
            throw new Error('Could not extract reCAPTCHA sitekey');
        }
        console.log(`✅ Sitekey extracted: ${recaptchaParams.sitekey}`);

        console.log('📤 Submitting reCAPTCHA task to 2captcha...');
        const taskId = await submitCaptcha(recaptchaParams.sitekey, page.url(), CAPTCHA.DEFAULT_MIN_SCORE, recaptchaParams);
        console.log(`✅ Task submitted with ID: ${taskId}`);

        console.log('⏳ Polling for captcha solution...');
        const token = await pollCaptchaResult(taskId);
        console.log(`✅ Captcha solved: ${token.substring(0, 20)}...`);

        console.log('🚫 Disabling page reCAPTCHA execution...');
        await page.evaluate(() => {
            if (window.grecaptcha && window.grecaptcha.execute) {
                window.grecaptcha.execute = function () {
                    console.log('🚫 Page reCAPTCHA execution blocked');
                    return Promise.resolve('BLOCKED');
                };
            }
        });

        await interceptSendCodeAPI(page);

        const injectionResult = await injectRecaptchaToken(page, token);
        if (!injectionResult.success) {
            throw new Error(`Token injection failed: ${injectionResult.error}`);
        }
        console.log('✅ Token injected successfully');

        console.log('🖱️ Clicking Send Code button...');
        await page.waitForSelector(SELECTORS.SEND_CODE_BUTTON, {timeout: TIMEOUTS.ELEMENT_WAIT});

        const apiResponsePromise = new Promise((resolve) => {
            page.on('response', async (response) => {
                if (response.url().includes(API_PATHS.SEND_CODE)) {
                    try {
                        const body = await response.text();
                        const isHttpSuccess = response.status() >= 200 && response.status() < 300;
                        const hasRecaptchaError = ERROR_PATTERNS.RECAPTCHA_INVALID.some(pattern =>
                            body.includes(pattern)
                        );

                        resolve({
                            status: response.status(),
                            statusText: response.statusText(),
                            body: body,
                            success: isHttpSuccess && !hasRecaptchaError
                        });
                    } catch (error) {
                        resolve({
                            status: response.status(),
                            statusText: response.statusText(),
                            error: error.message,
                            success: false
                        });
                    }
                }
            });
        });

        await page.click(SELECTORS.SEND_CODE_BUTTON);

        console.log('⏳ Waiting for SendCode API response...');
        const apiResult = await Promise.race([
            apiResponsePromise,
            new Promise((_, reject) => setTimeout(() => reject(new Error('API response timeout')), TIMEOUTS.API_RESPONSE_TIMEOUT))
        ]);

        console.log('📨 SendCode API Result:', apiResult);

        if (apiResult.success) {
            console.log('✅ Send code successful! Waiting for email verification input...');

            try {
                await page.waitForSelector(SELECTORS.VERIFICATION_CODE_INPUT, {
                    timeout: TIMEOUTS.VERIFICATION_INPUT_WAIT
                });
                console.log('✅ Email verification code input appeared - process completed successfully!');

                console.log('🔄 Browser will remain open for manual verification code entry...');
                console.log('Press Ctrl+C to exit when done.');

                await new Promise(() => {});

            } catch (error) {
                console.log('⚠️ Verification input not found, but API call was successful');
            }

        } else {
            console.log('❌ Send code failed');
            console.log('📨 API Response:', apiResult);
        }

    } catch (error) {
        console.error('❌ Error in main process:', error.message);
    } finally {
        if (browser) {
            console.log('🔄 Keeping browser open for manual interaction...');
        }
    }
}

process.on('SIGINT', () => {
    console.log('\n👋 Shutting down gracefully...');
    process.exit(0);
});

main().catch(console.error);