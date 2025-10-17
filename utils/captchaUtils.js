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

  async prepareRecaptchaV3Task(pageUrl, siteKey, minScore = null) {
    try {
      console.log('Preparing enhanced reCAPTCHA v3 task...');
      console.log('Action parameter removed as suggested by 2captcha support');
      
      const task = {
        type: 'RecaptchaV3TaskProxyless',
        websiteURL: pageUrl,
        websiteKey: siteKey,
        minScore: minScore || config.RECAPTCHA_MIN_SCORE || 0.7,
        isEnterprise: false,
        apiDomain: 'www.google.com'
      };
      
      console.log('Enhanced reCAPTCHA v3 task prepared:', {
        type: task.type,
        websiteURL: task.websiteURL,
        websiteKey: task.websiteKey,
        minScore: task.minScore,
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

        await new Promise(resolve => setTimeout(resolve, 500)); // Check every 500ms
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

// Standalone functions for the simplified workflow
async function submitCaptcha(sitekey, pageUrl, minScore = 0.7, recaptchaParams = {}) {
    try {
        console.log('📤 Submitting reCAPTCHA v3 task to 2captcha using RecaptchaV3TaskProxyless...');
        console.log(`   Sitekey: ${sitekey}`);
        console.log(`   Page URL: ${pageUrl}`);
        console.log(`   Min Score: ${minScore}`);
        
        // Direct access to environment variable
        const apiKey = process.env.CAPTCHA_API_KEY;
        console.log(`   API Key length: ${apiKey?.length}`);
        console.log(`   API Key value: ${apiKey?.substring(0, 8)}`);
        
        // Build the task object according to RecaptchaV3TaskProxyless specification
        const task = {
            type: 'RecaptchaV3TaskProxyless',
            websiteURL: pageUrl,
            websiteKey: sitekey,
            minScore: minScore
        };
        
        // Add optional parameters if provided
        if (recaptchaParams.pageAction) {
            task.pageAction = recaptchaParams.pageAction;
            console.log(`   Page Action: ${recaptchaParams.pageAction}`);
        }
        
        if (recaptchaParams.isEnterprise) {
            task.isEnterprise = recaptchaParams.isEnterprise;
            console.log(`   Enterprise: ${recaptchaParams.isEnterprise}`);
        }
        
        if (recaptchaParams.apiDomain) {
            task.apiDomain = recaptchaParams.apiDomain;
            console.log(`   API Domain: ${recaptchaParams.apiDomain}`);
        }
        
        console.log('   Task object:', JSON.stringify(task, null, 2));
        
        const response = await fetch('https://2captcha.com/createTask', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                clientKey: apiKey,
                task: task
            })
        });

        const data = await response.json();
        console.log('📨 2captcha response:', data);

        if (data.errorId === 0) {
            console.log(`✅ Task submitted successfully. Task ID: ${data.taskId}`);
            return data.taskId;
        } else {
            throw new Error(`Failed to submit captcha: ${data.errorDescription || 'Unknown error'}`);
        }
    } catch (error) {
        console.error('❌ Error submitting captcha:', error.message);
        throw error;
    }
}

async function pollCaptchaResult(taskId) {
    try {
        console.log(`⏳ Polling for captcha result. Task ID: ${taskId}`);
        
        const maxAttempts = 60; // 2 minutes with 2-second intervals
        let attempts = 0;
        
        while (attempts < maxAttempts) {
            await new Promise(resolve => setTimeout(resolve, 2000)); // Wait 2 seconds
            
            const response = await fetch('https://2captcha.com/getTaskResult', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    clientKey: process.env.CAPTCHA_API_KEY,
                    taskId: taskId
                })
            });
            
            const data = await response.json();
            console.log(`📨 Polling response (attempt ${attempts + 1}):`, data);
            
            if (data.errorId === 0 && data.status === 'ready') {
                console.log('✅ Captcha solved successfully!');
                const token = data.solution.gRecaptchaResponse;
                
                // Validate token before returning
                const captchaUtils = new CaptchaUtils();
                const isValid = await captchaUtils.validateRecaptchaToken(token);
                
                if (!isValid) {
                    console.log('⚠️ Token validation failed, requesting new token...');
                    throw new Error('Invalid token received from 2captcha');
                }
                
                console.log('✅ Token validation passed');
                console.log(`🔑 Token length: ${token.length}`);
                console.log(`🔑 Token preview: ${token.substring(0, 50)}...`);
                
                return token;
            } else if (data.errorId === 0 && data.status === 'processing') {
                attempts++;
                console.log(`⏳ Attempt ${attempts}/${maxAttempts} - Still processing...`);
            } else {
                console.log(`❌ Captcha solving failed. ErrorId: ${data.errorId}, Status: ${data.status}, Error: ${data.errorDescription || 'Unknown error'}`);
                throw new Error(`Captcha solving failed: ${data.errorDescription || 'Unknown error'}`);
            }
        }
        
        throw new Error('Captcha solving timeout - maximum attempts reached');
        
    } catch (error) {
        console.error('❌ Error polling captcha result:', error.message);
        throw error;
    }
}

export default CaptchaUtils;
export { submitCaptcha, pollCaptchaResult };
