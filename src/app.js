import BrowserUtils from '../utils/browserUtils.js';
import ApiUtils from '../utils/apiUtils.js';
import CaptchaUtils from '../utils/captchaUtils.js';
import config from '../config/constants.js';

class UnumCaptchaSolver {
    constructor() {
        this.browserUtils = new BrowserUtils();
        this.apiUtils = new ApiUtils();
        this.captchaUtils = new CaptchaUtils();
        this.maxRetries = config.MAX_RETRIES || 3;
        this.retryDelay = config.TIMEOUTS.RETRY_DELAY || 5000;
    }

    async solveCaptcha(username, password) {
        let browser = null;
        let retryCount = 0;

        while (retryCount < this.maxRetries) {
            try {
                console.log(`\n=== Unum reCAPTCHA v3 Solving Attempt ${retryCount + 1}/${this.maxRetries} ===`);
                
                // Initialize browser and navigate to login page
                browser = await this.browserUtils.initializeBrowser();
                const page = await this.browserUtils.navigateToLogin(browser);
                
                // Perform login to reach MFA page
                console.log('Performing login...');
                await this.browserUtils.performLogin(username, password);
                
                // Wait for reCAPTCHA to appear on MFA page
                console.log('Waiting for reCAPTCHA on MFA page...');
                const recaptchaDetected = await this.browserUtils.waitForRecaptcha(page);
                
                if (!recaptchaDetected) {
                    throw new Error('reCAPTCHA not detected on MFA page');
                }

                console.log('reCAPTCHA detected, preparing task for 2Captcha...');
                
                // First, try to capture a real reCAPTCHA execution for comparison
                console.log('🔍 Testing real reCAPTCHA execution first...');
                const realTokenResult = await this.browserUtils.captureRealRecaptchaExecution(page);
                
                if (realTokenResult.success) {
                    console.log('🎉 Real reCAPTCHA token captured! Testing with real token...');
                    console.log('Real token details:', {
                        length: realTokenResult.tokenLength,
                        prefix: realTokenResult.tokenPrefix,
                        action: realTokenResult.action
                    });
                    
                    // Test the real token first
                    await this.captchaUtils.storeToken(realTokenResult.token);
                    await this.browserUtils.injectRecaptchaToken(page, realTokenResult.token);
                    
                    const requestPromise = this.browserUtils.monitorApiRequests(page);
                    await page.waitForTimeout(1000);
                    
                    console.log('🧪 Testing real reCAPTCHA token...');
                    const realTokenApiResult = await this.browserUtils.clickAndMonitorApi(page, requestPromise);
                    
                    if (realTokenApiResult.success) {
                        console.log('✅ Real reCAPTCHA token worked! The issue is with 2Captcha tokens.');
                        return {
                            success: true,
                            method: 'real_recaptcha',
                            token: realTokenResult.token,
                            apiResult: realTokenApiResult
                        };
                    } else {
                        console.log('❌ Even real reCAPTCHA token failed. Issue might be elsewhere.');
                        console.log('Real token API result:', realTokenApiResult);
                    }
                } else {
                    console.log('❌ Could not capture real reCAPTCHA token:', realTokenResult.error);
                }

                // Prepare reCAPTCHA v3 task data for 2Captcha
                console.log('📋 Falling back to 2Captcha...');
                const taskData = await this.captchaUtils.prepareRecaptchaV3Task(
                    this.browserUtils.getMfaUrl(),
                    this.browserUtils.getRecaptchaSiteKey(),
                    config.RECAPTCHA_ACTION,
                    0.3 // minimum score
                );
                
                // Submit task to 2Captcha
                console.log('Submitting reCAPTCHA v3 task to 2Captcha...');
                const taskId = await this.apiUtils.solveRecaptchaV3(taskData);
                
                if (!taskId) {
                    throw new Error('Failed to submit reCAPTCHA v3 task to 2Captcha');
                }

                console.log(`reCAPTCHA v3 task submitted successfully. Task ID: ${taskId}`);
                
                // Poll for solution (token)
                console.log('Waiting for reCAPTCHA v3 token...');
                const solution = await this.apiUtils.pollForSolution(taskId);
                
                if (!solution || !solution.gRecaptchaResponse) {
                    throw new Error('No valid reCAPTCHA v3 token received from 2Captcha');
                }

                const recaptchaToken = solution.gRecaptchaResponse;
                console.log('reCAPTCHA v3 token received:', recaptchaToken.substring(0, 50) + '...');
                
                // Store and inject the token
                await this.captchaUtils.storeToken(recaptchaToken);
                
                // Hybrid approach: Inject token then monitor API
                console.log('🔄 Using hybrid approach: inject token then monitor API...');
                
                // Inject the reCAPTCHA token into the page
                console.log('Injecting reCAPTCHA token...');
                await this.browserUtils.injectRecaptchaToken(page, recaptchaToken);
                
                // Set up API request monitoring
                console.log('Setting up request monitoring...');
                const requestPromise = this.browserUtils.monitorApiRequests(page);
                
                // Small delay to ensure monitoring is active
                await page.waitForTimeout(1000);
                
                // Click the "Send Code" button and wait for the API call
                console.log('Clicking Send Code button and monitoring API calls...');
                const apiResult = await this.browserUtils.clickAndMonitorApi(page, requestPromise);
                
                // Analyze the API result
                const mfaSuccess = apiResult.success;
                
                if (mfaSuccess) {
                    console.log('✅ reCAPTCHA v3 solved and MFA process initiated successfully!');
                    
                    // Keep browser open for a moment to see the result
                    await page.waitForTimeout(config.TIMEOUTS.ELEMENT_WAIT);
                    
                    return {
                        success: true,
                        attempts: retryCount + 1,
                        taskId: taskId,
                        token: recaptchaToken,
                        tokenInfo: this.captchaUtils.getTokenInfo()
                    };
                } else {
                    throw new Error('MFA process was not initiated successfully');
                }

            } catch (error) {
                console.error(`❌ Attempt ${retryCount + 1} failed:`, error.message);
                
                retryCount++;
                
                if (retryCount < this.maxRetries) {
                    console.log(`Retrying in ${this.retryDelay / 1000} seconds...`);
                    await new Promise(resolve => setTimeout(resolve, this.retryDelay));
                }
            } finally {
                if (browser) {
                    await this.browserUtils.closeBrowser(browser);
                }
            }
        }

        console.error(`❌ All ${this.maxRetries} attempts failed`);
        return {
            success: false,
            attempts: this.maxRetries,
            error: 'Maximum retry attempts exceeded'
        };
    }

    async cleanup() {
        try {
            await this.browserUtils.cleanup();
            this.captchaUtils.reset();
            console.log('Cleanup completed');
        } catch (error) {
            console.error('Error during cleanup:', error.message);
        }
    }
}

// Main execution
async function main() {
    const solver = new UnumCaptchaSolver();
    
    try {
        console.log('🚀 Starting Unum reCAPTCHA v3 Solver...');
    console.log(`Login URL: ${config.LOGIN_URL}`);
        
        // Get credentials from environment variables or prompt user
        const username = process.env.UNUM_USERNAME;
        const password = process.env.UNUM_PASSWORD;
        
        if (!username || !password) {
            console.error('❌ Please set UNUM_USERNAME and UNUM_PASSWORD environment variables');
            console.log('Example: export UNUM_USERNAME="your_username"');
            console.log('Example: export UNUM_PASSWORD="your_password"');
            process.exit(1);
        }
        
        const result = await solver.solveCaptcha(username, password);
        
        if (result.success) {
            console.log(`\n🎉 Unum reCAPTCHA v3 solved successfully in ${result.attempts} attempt(s)!`);
            console.log('Token Info:', result.tokenInfo);
        } else {
            console.log(`\n💥 Failed to solve reCAPTCHA v3 after ${result.attempts} attempts.`);
            process.exit(1);
        }
        
    } catch (error) {
        console.error('💥 Fatal error:', error.message);
        process.exit(1);
    } finally {
        await setTimeout(()=>{}, 20000)
        await solver.cleanup();
    }
}

// Handle process termination
process.on('SIGINT', async () => {
    console.log('\n🛑 Process interrupted. Cleaning up...');
    process.exit(0);
});

process.on('SIGTERM', async () => {
    console.log('\n🛑 Process terminated. Cleaning up...');
    process.exit(0);
});

// Run the application
if (import.meta.url === `file://${process.argv[1]}`) {
    main().catch(error => {
        console.error('💥 Unhandled error:', error);
        process.exit(1);
    });
}

export default UnumCaptchaSolver;