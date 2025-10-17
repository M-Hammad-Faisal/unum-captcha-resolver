import dotenv from 'dotenv';

// Load environment variables FIRST before any other imports
dotenv.config();

import { setupBrowser, performLogin, extractSitekey, injectRecaptchaToken, interceptSendCodeAPI } from './utils/browserUtils.js';
import { submitCaptcha, pollCaptchaResult } from './utils/captchaUtils.js';
import constants from './config/constants.js';

const { LOGIN_URL, SELECTORS, TIMEOUTS } = constants;

async function main() {
    let browser = null;
    let page = null;
    
    try {
        console.log('🚀 Starting streamlined UNUM captcha resolver...');
        
        // Setup browser
        browser = await setupBrowser();
        page = await browser.newPage();
        
        // Go to site
        console.log('🌐 Navigating to login page...');
        await page.goto(LOGIN_URL, { waitUntil: 'networkidle' });
        
        // Enter username and password
        const loginResult = await performLogin(page, process.env.UNUM_USERNAME, process.env.UNUM_PASSWORD);
        if (!loginResult.success) {
            throw new Error(`Login failed: ${loginResult.error}`);
        }
        console.log('✅ Login successful');
        
        // Wait for page to load and reCAPTCHA to initialize
        console.log('⏳ Waiting for page to load and reCAPTCHA to initialize...');
        await new Promise(resolve => setTimeout(resolve, 3000));
        
        // Debug: Check current page
        const currentUrl = page.url();
        const pageTitle = await page.title();
        console.log(`📍 Current page: ${currentUrl}`);
        console.log(`📄 Page title: ${pageTitle}`);      
        // Extract site key and parameters
        const recaptchaParams = await extractSitekey(page);
        if (!recaptchaParams || !recaptchaParams.sitekey) {
            throw new Error('Could not extract reCAPTCHA sitekey');
        }
        console.log(`✅ Sitekey extracted: ${recaptchaParams.sitekey}`);
        
        // Submit task to 2captcha with extracted parameters
        console.log('📤 Submitting reCAPTCHA task to 2captcha...');
        const taskId = await submitCaptcha(recaptchaParams.sitekey, page.url(), 0.9, recaptchaParams); // Using 0.9 for higher quality
        console.log(`✅ Task submitted with ID: ${taskId}`);
        
        // Poll for captcha response
        console.log('⏳ Polling for captcha solution...');
        const token = await pollCaptchaResult(taskId);
        console.log(`✅ Captcha solved: ${token.substring(0, 20)}...`);
        
        // FIRST: Disable page's reCAPTCHA to prevent it from generating its own token
        console.log('🚫 Disabling page reCAPTCHA execution...');
        await page.evaluate(() => {
            if (window.grecaptcha && window.grecaptcha.execute) {
                window.grecaptcha.execute = function() {
                    console.log('🚫 Page reCAPTCHA execution blocked');
                    return Promise.resolve('BLOCKED');
                };
            }
        });
        
        // Start intercepting send code API BEFORE injection
        await interceptSendCodeAPI(page);
        
        // Inject token in site
        const injectionResult = await injectRecaptchaToken(page, token);
        if (!injectionResult.success) {
            throw new Error(`Token injection failed: ${injectionResult.error}`);
        }
        console.log('✅ Token injected successfully');
        
        // Click send code button
        console.log('🖱️ Clicking Send Code button...');
        await page.waitForSelector(SELECTORS.SEND_CODE_BUTTON, { timeout: 10000 });
        
        // Set up promise to capture API response
        const apiResponsePromise = new Promise((resolve) => {
            page.on('response', async (response) => {
                if (response.url().includes('/Multifactor/SendCode')) {
                    try {
                        const body = await response.text();
                        const isHttpSuccess = response.status() >= 200 && response.status() < 300;
                        
                        // Check for reCAPTCHA validation errors in the response body
                        const hasRecaptchaError = body.includes('Recaptcha_Is_Not_Valid') || 
                                                body.includes('recaptcha') && body.includes('not valid');
                        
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
        
        // Click the button
        await page.click(SELECTORS.SEND_CODE_BUTTON);
        
        // Wait for API response
        console.log('⏳ Waiting for SendCode API response...');
        const apiResult = await Promise.race([
            apiResponsePromise,
            new Promise((_, reject) => setTimeout(() => reject(new Error('API response timeout')), 10000))
        ]);
        
        console.log('📨 SendCode API Result:', apiResult);
        
        if (apiResult.success) {
            console.log('✅ Send code successful! Waiting for email verification input...');
            
            // Wait for verification code input to appear
            try {
                await page.waitForSelector('input[type="text"][placeholder*="code"], input[name*="code"], input[id*="code"]', { 
                    timeout: 15000 
                });
                console.log('✅ Email verification code input appeared - process completed successfully!');
                
                // Keep browser open for manual code entry
                console.log('🔄 Browser will remain open for manual verification code entry...');
                console.log('Press Ctrl+C to exit when done.');
                
                // Keep the process alive
                await new Promise(() => {});
                
            } catch (error) {
                console.log('⚠️ Verification input not found, but API call was successful');
                console.log('📋 Current page state:');
                
                const pageState = await page.evaluate(() => ({
                    url: window.location.href,
                    title: document.title,
                    bodyText: document.body.innerText.substring(0, 500)
                }));
                
                console.log(pageState);
            }
            
        } else {
            console.log('❌ Send code failed. Attempting retry...');
            await retryProcess(page, sitekey, 1);
        }
        
    } catch (error) {
        console.error('❌ Error in main process:', error.message);
        
        if (page) {
            // Try to reload and retry up to 3 times
            await retryProcess(page, null, 1);
        }
    }
}

async function retryProcess(page, sitekey, attempt) {
    if (attempt > 3) {
        console.log('❌ Maximum retry attempts reached. Exiting...');
        return;
    }
    
    console.log(`🔄 Retry attempt ${attempt}/3...`);
    
    try {
        // Reload page
        await page.reload({ waitUntil: 'networkidle' });
        await new Promise(resolve => setTimeout(resolve, 3000));
        
        // Always extract recaptchaParams to get pageAction
        const recaptchaParams = await extractSitekey(page);
        if (!recaptchaParams || !recaptchaParams.sitekey) {
            throw new Error('Could not extract sitekey on retry');
        }
        sitekey = recaptchaParams.sitekey;
        
        // Try different pageActions based on attempt number
        const pageActions = ['submit', 'verify', 'login', 'homepage', '', 'verifyYourIdentity'];
        const currentAction = pageActions[attempt - 1] || pageActions[0];
        recaptchaParams.pageAction = currentAction;
        console.log(`🎯 Trying pageAction: "${currentAction}" (attempt ${attempt})`);
        
        // Submit new captcha task with pageAction
        const taskId = await submitCaptcha(sitekey, page.url(), 0.6, recaptchaParams); // Try lower score with pageAction
        const token = await pollCaptchaResult(taskId);
        
        // FIRST: Disable page's reCAPTCHA to prevent it from generating its own token
        console.log('🚫 Disabling page reCAPTCHA execution (retry)...');
        await page.evaluate(() => {
            if (window.grecaptcha && window.grecaptcha.execute) {
                window.grecaptcha.execute = function() {
                    console.log('🚫 Page reCAPTCHA execution blocked (retry)');
                    return Promise.resolve('BLOCKED');
                };
            }
        });
        
        // Start intercepting BEFORE injection
        await interceptSendCodeAPI(page);
        
        // Inject and try again
        await injectRecaptchaToken(page, token);
        
        const apiResponsePromise = new Promise((resolve) => {
            page.on('response', async (response) => {
                if (response.url().includes('/Multifactor/SendCode')) {
                    try {
                        const body = await response.text();
                        const isHttpSuccess = response.status() >= 200 && response.status() < 300;
                        
                        // Check for reCAPTCHA validation errors in the response body
                        const hasRecaptchaError = body.includes('Recaptcha_Is_Not_Valid') || 
                                                body.includes('recaptcha') && body.includes('not valid');
                        
                        resolve({
                            status: response.status(),
                            body: body,
                            success: isHttpSuccess && !hasRecaptchaError
                        });
                    } catch (error) {
                        resolve({ success: false, error: error.message });
                    }
                }
            });
        });
        
        await page.click(SELECTORS.SEND_CODE_BUTTON);
        const apiResult = await Promise.race([
            apiResponsePromise,
            new Promise((_, reject) => setTimeout(() => reject(new Error('Timeout')), 10000))
        ]);
        
        if (apiResult.success) {
            console.log(`✅ Retry ${attempt} successful!`);
            
            try {
                await page.waitForSelector('input[type="text"][placeholder*="code"], input[name*="code"], input[id*="code"]', { 
                    timeout: 15000 
                });
                console.log('✅ Email verification code input appeared!');
                
                // Keep browser open
                console.log('🔄 Browser will remain open for manual verification code entry...');
                await new Promise(() => {});
                
            } catch (error) {
                console.log('⚠️ Verification input not found, but API call was successful');
            }
        } else {
            console.log(`❌ Retry ${attempt} failed`);
            await retryProcess(page, sitekey, attempt + 1);
        }
        
    } catch (error) {
        console.error(`❌ Error in retry ${attempt}:`, error.message);
        await retryProcess(page, sitekey, attempt + 1);
    }
}

// Handle graceful shutdown
process.on('SIGINT', () => {
    console.log('\n👋 Shutting down gracefully...');
    process.exit(0);
});

// Start the process
main().catch(console.error);