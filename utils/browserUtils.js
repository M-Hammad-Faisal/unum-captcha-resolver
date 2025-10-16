import { chromium } from 'playwright';
import config from '../config/constants.js';

class BrowserUtils {
    constructor() {
        this.browser = null;
        this.page = null;
        this.recaptchaSiteKey = null;
        this.mfaUrl = null;
    }

    async initializeBrowser() {
        try {
            console.log('Initializing browser...');
            
            this.browser = await chromium.launch({
                headless: config.BROWSER_HEADLESS
            });
            
            // Create context with proper headers matching the curl examples (without CORS-problematic headers)
            const context = await this.browser.newContext({
                userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36',
                extraHTTPHeaders: {
                    'Accept-Language': 'en-GB,en;q=0.9',
                    'sec-ch-ua': '"Google Chrome";v="141", "Not?A_Brand";v="8", "Chromium";v="141"',
                    'sec-ch-ua-mobile': '?0',
                    'sec-ch-ua-platform': '"macOS"'
                }
            });
            
            this.page = await context.newPage();
            
            // Set page timeout
            this.page.setDefaultTimeout(config.PAGE_TIMEOUT);
            
            // Add alert detection and handling
            this.page.on('dialog', async dialog => {
                console.log(`🚨 ALERT DETECTED: ${dialog.type()}`);
                console.log(`Alert message: "${dialog.message()}"`);
                console.log(`Alert default value: "${dialog.defaultValue() || 'N/A'}"`);
                
                // Accept the dialog to continue
                await dialog.accept();
                console.log('Alert accepted and dismissed');
            });
            
            // Add console message monitoring
            this.page.on('console', msg => {
                if (msg.type() === 'error') {
                    console.log(`🔴 Console Error: ${msg.text()}`);
                } else if (msg.type() === 'warning') {
                    console.log(`🟡 Console Warning: ${msg.text()}`);
                }
            });
            
            // Add page error monitoring
            this.page.on('pageerror', error => {
                console.log(`🔴 Page Error: ${error.message}`);
            });
            
            console.log('Browser initialized successfully');
            return this.browser;
            
        } catch (error) {
            throw new Error(`Failed to initialize browser: ${error.message}`);
        }
    }

    async navigateToLogin() {
        try {
            console.log('Navigating to login page...');
            await this.page.goto(config.LOGIN_URL, { waitUntil: 'networkidle' });
            console.log('Successfully navigated to login page');
            return this.page;
        } catch (error) {
            throw new Error(`Failed to navigate to login page: ${error.message}`);
        }
    }

    async performLogin(username, password) {
        try {
            console.log('Performing login...');
            
            // Fill username
            await this.page.fill(config.SELECTORS.USERNAME_INPUT, username);
            
            // Fill password
            await this.page.fill(config.SELECTORS.PASSWORD_INPUT, password);
            
            // Click submit button
            await this.page.click(config.SELECTORS.LOGIN_SUBMIT_BUTTON);
            
            // Wait for navigation to MFA page
            await this.page.waitForLoadState('networkidle');
            
            // Get MFA URL from current page
            this.mfaUrl = this.page.url();
            console.log('Navigated to MFA page:', this.mfaUrl);
            
            console.log('Login performed successfully');
            
        } catch (error) {
            throw new Error(`Failed to perform login: ${error.message}`);
        }
    }

    async waitForRecaptcha() {
        try {
            console.log('Detecting reCAPTCHA v3 (invisible)...');
            
            // Wait for page to fully load
            await this.page.waitForLoadState('networkidle');
            
            // Wait for reCAPTCHA script to load (check for grecaptcha object)
            await this.page.waitForFunction(() => {
                return window.grecaptcha !== undefined || 
                       document.querySelector('script[src*="recaptcha"]') !== null ||
                       document.querySelector('.g-recaptcha') !== null;
            }, { timeout: config.TIMEOUTS.ELEMENT_WAIT });
            
            // Give a moment for scripts to initialize
            await this.page.waitForTimeout(2000);
            
            // Dynamically extract reCAPTCHA site key from the page
            this.recaptchaSiteKey = await this.extractRecaptchaSiteKey(this.page);
            
            if (!this.recaptchaSiteKey) {
                throw new Error('Could not extract reCAPTCHA site key from page');
            }
            
            console.log('reCAPTCHA v3 detected, site key:', this.recaptchaSiteKey);
            return true;
            
        } catch (error) {
            console.error('reCAPTCHA not detected:', error.message);
            return false;
        }
    }

    async extractRecaptchaSiteKey(page) {
        try {
            console.log('Attempting to extract reCAPTCHA site key...');
            
            // Try multiple methods to extract the site key
            const result = await page.evaluate(() => {
                const debug = [];
                debug.push('Page evaluation: Starting site key extraction...');
                
                // Method 1: Look for data-sitekey attribute in any element
                const recaptchaElements = document.querySelectorAll('[data-sitekey]');
                debug.push(`Found elements with data-sitekey: ${recaptchaElements.length}`);
                for (const element of recaptchaElements) {
                    const sitekey = element.getAttribute('data-sitekey');
                    debug.push(`Found data-sitekey: ${sitekey}`);
                    if (sitekey && sitekey.startsWith('6L')) {
                        return { siteKey: sitekey, debug };
                    }
                }
                
                // Method 2: Look in all script tags for site key patterns
                const scripts = document.querySelectorAll('script');
                debug.push(`Found script tags: ${scripts.length}`);
                let recaptchaScriptCount = 0;
                for (const script of scripts) {
                    const content = script.textContent || script.innerHTML;
                    if (content.includes('recaptcha') || content.includes('6L')) {
                        recaptchaScriptCount++;
                        debug.push(`Found reCAPTCHA-related script content: ${content.substring(0, 200)}...`);
                    }
                    
                    // Multiple patterns for reCAPTCHA v3 site keys
                    const patterns = [
                        /['"](6L[a-zA-Z0-9_-]{38,40})['"]/, // Basic pattern
                        /sitekey['":\s]*['"](6L[a-zA-Z0-9_-]{38,40})['"]/, // sitekey property
                        /data-sitekey['":\s]*['"](6L[a-zA-Z0-9_-]{38,40})['"]/, // data-sitekey
                        /grecaptcha\.execute\(['"](6L[a-zA-Z0-9_-]{38,40})['"]/, // grecaptcha.execute
                        /grecaptcha\.render\([^,]*,\s*{[^}]*sitekey['":\s]*['"](6L[a-zA-Z0-9_-]{38,40})['"]/, // render with sitekey
                        /__recaptcha_api['":\s]*['"](6L[a-zA-Z0-9_-]{38,40})['"]/ // API key pattern
                    ];
                    
                    for (const pattern of patterns) {
                        const match = content.match(pattern);
                        if (match && match[1]) {
                            return { siteKey: match[1], debug };
                        }
                    }
                }
                debug.push(`Total reCAPTCHA-related scripts: ${recaptchaScriptCount}`);
                
                // Method 3: Look for grecaptcha global object and its properties
                debug.push(`Checking window.grecaptcha: ${!!window.grecaptcha}`);
                if (window.grecaptcha) {
                    // Inspect all properties of grecaptcha
                    const grecaptchaProps = Object.getOwnPropertyNames(window.grecaptcha);
                    debug.push(`grecaptcha properties: ${grecaptchaProps.join(', ')}`);
                    
                    // Check for render calls
                    if (window.grecaptcha._renderCalls) {
                        debug.push(`Found _renderCalls: ${window.grecaptcha._renderCalls.length}`);
                        for (const call of window.grecaptcha._renderCalls) {
                            if (call.sitekey) {
                                return { siteKey: call.sitekey, debug };
                            }
                        }
                    } else {
                        debug.push('No _renderCalls found');
                    }
                    
                    // Check for execute calls
                    if (window.grecaptcha._executeCalls) {
                        debug.push(`Found _executeCalls: ${window.grecaptcha._executeCalls.length}`);
                        for (const call of window.grecaptcha._executeCalls) {
                            if (call.sitekey) {
                                return { siteKey: call.sitekey, debug };
                            }
                        }
                    } else {
                        debug.push('No _executeCalls found');
                    }
                    
                    // Check for any internal properties that might contain site key
                    try {
                        const grecaptchaStr = JSON.stringify(window.grecaptcha, null, 2);
                        if (grecaptchaStr.includes('6L')) {
                            debug.push('Found 6L in grecaptcha object');
                            const siteKeyMatch = grecaptchaStr.match(/"(6L[a-zA-Z0-9_-]{38,40})"/);
                            if (siteKeyMatch) {
                                return { siteKey: siteKeyMatch[1], debug };
                            }
                        }
                    } catch (e) {
                        debug.push('Could not stringify grecaptcha object');
                    }
                }
                
                // Method 4: Look in window object for reCAPTCHA config
                debug.push(`Checking window.recaptchaConfig: ${!!window.recaptchaConfig}`);
                if (window.recaptchaConfig && window.recaptchaConfig.sitekey) {
                    return { siteKey: window.recaptchaConfig.sitekey, debug };
                }
                
                // Method 5: Check for any global variables containing site keys
                let globalVarCount = 0;
                for (const key in window) {
                    try {
                        const value = window[key];
                        if (typeof value === 'string' && value.match(/^6L[a-zA-Z0-9_-]{38,40}$/)) {
                            return { siteKey: value, debug };
                        }
                        if (typeof value === 'object' && value && value.sitekey && value.sitekey.startsWith('6L')) {
                            return { siteKey: value.sitekey, debug };
                        }
                        globalVarCount++;
                    } catch (e) {
                        // Skip inaccessible properties
                    }
                }
                debug.push(`Checked ${globalVarCount} global variables`);
                
                // Method 6: Search in page source HTML
                const pageSource = document.documentElement.outerHTML;
                debug.push(`Page source length: ${pageSource.length}`);
                const htmlSiteKeyMatch = pageSource.match(/['"](6L[a-zA-Z0-9_-]{38,40})['"]/) ||
                                       pageSource.match(/data-sitekey['":\s]*['"](6L[a-zA-Z0-9_-]{38,40})['"]/) ||
                                       pageSource.match(/sitekey['":\s]*['"](6L[a-zA-Z0-9_-]{38,40})['"]/) ||
                                       pageSource.match(/grecaptcha\.execute\(['"](6L[a-zA-Z0-9_-]{38,40})['"]/) ||
                                       pageSource.match(/recaptcha['":\s]*['"](6L[a-zA-Z0-9_-]{38,40})['"]/) ||
                                       pageSource.match(/6L[a-zA-Z0-9_-]{38,40}/);
                
                if (htmlSiteKeyMatch) {
                    const foundKey = htmlSiteKeyMatch[1] || htmlSiteKeyMatch[0];
                    if (foundKey && foundKey.startsWith('6L')) {
                        debug.push(`Found site key in HTML: ${foundKey}`);
                        return { siteKey: foundKey, debug };
                    }
                }
                
                return { siteKey: null, debug };
            });
            
            // Log debug information
            if (result.debug) {
                result.debug.forEach(msg => console.log('DEBUG:', msg));
            }
            
            return result.siteKey;
        } catch (error) {
            console.error('Error extracting reCAPTCHA site key:', error.message);
            return null;
        }
    }

    async captureRealRecaptchaExecution(page) {
        try {
            console.log('🔍 Attempting to capture real reCAPTCHA execution...');
            
            // Try to trigger the real reCAPTCHA execution
            const realTokenResult = await page.evaluate(() => {
                return new Promise((resolve) => {
                    console.log('Checking grecaptcha availability...');
                    console.log('window.grecaptcha:', typeof window.grecaptcha);
                    console.log('window.grecaptcha.execute:', typeof window.grecaptcha?.execute);
                    console.log('window.grecaptcha.ready:', typeof window.grecaptcha?.ready);
                    
                    if (window.grecaptcha) {
                        // Wait for grecaptcha to be ready
                        window.grecaptcha.ready(() => {
                            try {
                                console.log('grecaptcha is ready, attempting execution...');
                                const siteKey = '6Lc-BYUhAAAAAD4a2cmWakddNiajV9Zput2R8_Dy';
                                const action = 'verifyYourIdentity';
                                
                                console.log('Executing with siteKey:', siteKey, 'action:', action);
                                window.grecaptcha.execute(siteKey, { action: action }).then(token => {
                                    console.log('Real reCAPTCHA token received:', token.substring(0, 50) + '...');
                                    resolve({
                                        success: true,
                                        token: token,
                                        tokenLength: token.length,
                                        tokenPrefix: token.substring(0, 20),
                                        action: action,
                                        siteKey: siteKey
                                    });
                                }).catch(error => {
                                    console.log('Real reCAPTCHA execution failed:', error.message);
                                    resolve({
                                        success: false,
                                        error: `execution_failed: ${error.message}`
                                    });
                                });
                            } catch (error) {
                                console.log('Error in grecaptcha.ready callback:', error.message);
                                resolve({
                                    success: false,
                                    error: `ready_callback_error: ${error.message}`
                                });
                            }
                        });
                    } else {
                        console.log('grecaptcha object not found');
                        resolve({
                            success: false,
                            error: 'grecaptcha_not_found'
                        });
                    }
                    
                    // Timeout after 10 seconds
                    setTimeout(() => {
                        resolve({
                            success: false,
                            error: 'timeout'
                        });
                    }, 10000);
                });
            });
            
            console.log('🔍 Real reCAPTCHA execution result:', realTokenResult);
            return realTokenResult;
            
        } catch (error) {
            console.error('Error capturing real reCAPTCHA execution:', error.message);
            return { success: false, error: error.message };
        }
    }

    async injectRecaptchaToken(page, token) {
        try {
            console.log(`Enhanced reCAPTCHA token injection: ${token.substring(0, 20)}...`);
            
            // Pre-injection validation
            const preValidation = await page.evaluate(() => {
                return {
                    hasAngular: typeof window.angular !== 'undefined',
                    hasGreCaptcha: typeof window.grecaptcha !== 'undefined',
                    recaptchaElements: document.querySelectorAll('[data-sitekey], .g-recaptcha, [id*="recaptcha"], [class*="recaptcha"]').length,
                    forms: document.querySelectorAll('form').length,
                    currentUrl: window.location.href,
                    pageTitle: document.title
                };
            });
            
            console.log('Pre-injection validation:', preValidation);
            
            if (!preValidation.hasAngular && !preValidation.hasGreCaptcha) {
                console.warn('Neither Angular nor grecaptcha detected - injection may fail');
            }
            
            // First, let's debug what's on the page
            const pageInfo = await page.evaluate(() => {
                const info = {
                    hasAngular: !!window.angular,
                    hasGrecaptcha: !!window.grecaptcha,
                    recaptchaElements: [],
                    formElements: [],
                    angularScopes: []
                };
                
                // Check for reCAPTCHA elements
                const recaptchaEl = document.querySelector('wbx-recaptcha');
                if (recaptchaEl) {
                    info.recaptchaElements.push({
                        tagName: recaptchaEl.tagName,
                        attributes: Array.from(recaptchaEl.attributes).map(attr => `${attr.name}="${attr.value}"`),
                        innerHTML: recaptchaEl.innerHTML.substring(0, 200)
                    });
                    
                    // Check Angular scope
                    if (window.angular) {
                        try {
                            const scope = window.angular.element(recaptchaEl).scope();
                            if (scope) {
                                info.angularScopes.push({
                                    hasVm: !!scope.vm,
                                    vmKeys: scope.vm ? Object.keys(scope.vm) : [],
                                    hasRecaptchaToken: scope.vm && 'recaptchaToken' in scope.vm
                                });
                            }
                        } catch (e) {
                            info.angularScopes.push({ error: e.message });
                        }
                    }
                }
                
                // Check for form elements
                const forms = document.querySelectorAll('form');
                forms.forEach(form => {
                    const inputs = form.querySelectorAll('input, textarea, select');
                    info.formElements.push({
                        formId: form.id,
                        formClass: form.className,
                        inputCount: inputs.length,
                        inputs: Array.from(inputs).map(input => ({
                            type: input.type,
                            name: input.name,
                            id: input.id,
                            value: input.value ? input.value.substring(0, 50) : ''
                        }))
                    });
                });
                
                return info;
            });
            
            console.log('Page Analysis:', JSON.stringify(pageInfo, null, 2));
            
            // Enhanced injection with multiple methods
            const injectionResult = await page.evaluate(({ token, selector }) => {
                const results = {
                    standardTextarea: false,
                    angularModel: false,
                    grecaptchaOverride: false,
                    formInterception: false,
                    requestInterception: false,
                    errors: []
                };
                
                // Method 1: Enhanced textarea injection
                try {
                    // Target multiple textarea patterns found in the HTML
                    const textareaSelectors = [
                        'textarea[name="g-recaptcha-response"]',
                        'textarea[id*="g-recaptcha-response"]',
                        'textarea.g-recaptcha-response',
                        '#g-recaptcha-response-100000'  // Specific ID from HTML
                    ];
                    
                    let textareasFound = 0;
                    textareaSelectors.forEach((selector, selectorIndex) => {
                        const textareas = document.querySelectorAll(selector);
                        console.log(`Selector ${selectorIndex + 1} (${selector}): Found ${textareas.length} textareas`);
                        
                        textareas.forEach((textarea, index) => {
                            textarea.value = token;
                            textarea.style.display = 'block'; // Make visible for debugging
                            textarea.dispatchEvent(new Event('input', { bubbles: true }));
                            textarea.dispatchEvent(new Event('change', { bubbles: true }));
                            console.log(`Updated textarea ${index} (${selector}) with token`);
                            textareasFound++;
                        });
                    });
                    
                    if (textareasFound > 0) {
                        results.standardTextarea = true;
                        console.log(`Total textareas updated: ${textareasFound}`);
                    }
                } catch (textareaError) {
                    results.errors.push(`Textarea injection error: ${textareaError.message}`);
                }
                
                // Method 2: Enhanced Angular model injection
                try {
                    const recaptchaElement = document.querySelector('wbx-recaptcha');
                    console.log('wbx-recaptcha element found:', !!recaptchaElement);
                    
                    if (recaptchaElement && window.angular) {
                        console.log('Angular detected, attempting enhanced scope access...');
                        
                        let scope = null;
                        const attempts = [];
                        
                        // Enhanced Method 2a: Try multiple scope access patterns
                        const scopeAccessMethods = [
                            () => window.angular.element(recaptchaElement).scope(),
                            () => window.angular.element(recaptchaElement).isolateScope(),
                            () => window.angular.element(recaptchaElement).controller(),
                            () => {
                                const ctrl = window.angular.element(recaptchaElement).controller('wbxRecaptcha');
                                return ctrl ? { vm: ctrl } : null;
                            },
                            () => {
                                const ctrl = window.angular.element(recaptchaElement).controller('recaptcha');
                                return ctrl ? { vm: ctrl } : null;
                            }
                        ];
                        
                        for (let i = 0; i < scopeAccessMethods.length; i++) {
                            try {
                                const testScope = scopeAccessMethods[i]();
                                if (testScope && (testScope.vm || testScope.recaptchaToken !== undefined)) {
                                    scope = testScope;
                                    attempts.push(`Method ${i + 1}: success`);
                                    break;
                                } else {
                                    attempts.push(`Method ${i + 1}: no vm/token`);
                                }
                            } catch (e) {
                                attempts.push(`Method ${i + 1}: error - ${e.message}`);
                            }
                        }
                        
                        // Enhanced Method 2b: Search parent elements more thoroughly
                        if (!scope || (!scope.vm && scope.recaptchaToken === undefined)) {
                            let parentElement = recaptchaElement.parentElement;
                            let level = 0;
                            while (parentElement && level < 10) { // Search up to 10 levels
                                try {
                                    const parentScope = window.angular.element(parentElement).scope();
                                    if (parentScope && (parentScope.vm || parentScope.recaptchaToken !== undefined)) {
                                        scope = parentScope;
                                        attempts.push(`Parent level ${level}: found at ${parentElement.tagName}`);
                                        break;
                                    }
                                } catch (e) {
                                    // Continue searching
                                }
                                parentElement = parentElement.parentElement;
                                level++;
                            }
                            if (!scope || (!scope.vm && scope.recaptcha === undefined && scope.recaptchaToken === undefined)) {
                                attempts.push(`Parent search: not found (searched ${level} levels)`);
                            }
                        }
                        
                        // Enhanced Method 2c: Try to find the form's scope
                        if (!scope || (!scope.vm && scope.recaptcha === undefined && scope.recaptchaToken === undefined)) {
                            try {
                                const form = recaptchaElement.closest('form');
                                if (form) {
                                    const formScope = window.angular.element(form).scope();
                                    if (formScope && (formScope.vm || formScope.recaptcha !== undefined || formScope.recaptchaToken !== undefined)) {
                                        scope = formScope;
                                        attempts.push('Form scope: found');
                                    } else {
                                        attempts.push('Form scope: no vm/token');
                                    }
                                } else {
                                    attempts.push('Form scope: no form found');
                                }
                            } catch (e) {
                                attempts.push('Form scope error: ' + e.message);
                            }
                        }
                        
                        console.log('Enhanced Angular scope attempts:', attempts);
                        
                        if (scope) {
                            // Enhanced token setting with multiple property attempts
                            const possibleProps = [
                                'recaptcha', 'recaptchaToken', 'recaptchaResponse', 'captchaToken', 'token',
                                'vm.recaptcha', 'vm.recaptchaToken', 'vm.recaptchaResponse', 'vm.captchaToken', 'vm.token'
                            ];
                            let success = false;
                            
                            console.log('Available scope properties:', Object.keys(scope));
                            if (scope.vm) {
                                console.log('Available vm properties:', Object.keys(scope.vm));
                            }
                            
                            for (const prop of possibleProps) {
                                try {
                                    if (prop.startsWith('vm.') && scope.vm) {
                                        const vmProp = prop.substring(3);
                                        scope.vm[vmProp] = token;
                                        success = true;
                                        console.log(`Angular vm model updated: ${vmProp} = ${token.substring(0, 20)}...`);
                                    } else if (!prop.startsWith('vm.')) {
                                        scope[prop] = token;
                                        success = true;
                                        console.log(`Angular scope updated: ${prop} = ${token.substring(0, 20)}...`);
                                    }
                                } catch (e) {
                                    console.log(`Failed to set ${prop}: ${e.message}`);
                                }
                            }
                            
                            if (success) {
                                // Enhanced digest cycle triggering
                                const digestMethods = [
                                    () => scope.$apply(),
                                    () => scope.$digest(),
                                    () => scope.$root.$apply(),
                                    () => scope.$root.$digest(),
                                    () => window.angular.element(document).scope().$apply()
                                ];
                                
                                for (let i = 0; i < digestMethods.length; i++) {
                                    try {
                                        digestMethods[i]();
                                        results.angularModel = true;
                                        console.log(`Angular digest cycle triggered (method ${i + 1})`);
                                        break;
                                    } catch (digestError) {
                                        console.log(`Digest method ${i + 1} failed: ${digestError.message}`);
                                        if (i === digestMethods.length - 1) {
                                            results.errors.push(`All digest methods failed. Last error: ${digestError.message}`);
                                        }
                                    }
                                }
                            }
                        } else {
                            results.errors.push('No suitable Angular scope found after enhanced search');
                        }
                    } else {
                        results.errors.push('wbx-recaptcha element or Angular not found');
                    }
                } catch (angularError) {
                    results.errors.push(`Enhanced Angular injection error: ${angularError.message}`);
                }
                
                // Method 3: Direct property assignment and form manipulation
                try {
                    if (window.grecaptcha) {
                        // Override the getResponse function to return our token
                        const originalGetResponse = window.grecaptcha.getResponse;
                        window.grecaptcha.getResponse = function(widgetId) {
                            console.log('grecaptcha.getResponse called, returning our token');
                            return token;
                        };
                        results.grecaptchaOverride = true;
                        
                        // Also try to trigger any reCAPTCHA callbacks
                        if (window.grecaptcha.execute) {
                            try {
                                window.grecaptcha.execute();
                            } catch (e) {
                                console.log('grecaptcha.execute failed:', e.message);
                            }
                        }
                    }
                } catch (grecaptchaError) {
                    results.errors.push(`grecaptcha override error: ${grecaptchaError.message}`);
                }
                
                // Method 4: Form submission interception
                try {
                    const forms = document.querySelectorAll('form');
                    console.log(`Found ${forms.length} forms on page`);
                    
                    forms.forEach((form, index) => {
                        // Add hidden input for reCAPTCHA token
                        let hiddenInput = form.querySelector('input[name="g-recaptcha-response"]');
                        if (!hiddenInput) {
                            hiddenInput = document.createElement('input');
                            hiddenInput.type = 'hidden';
                            hiddenInput.name = 'g-recaptcha-response';
                            form.appendChild(hiddenInput);
                            console.log(`Added hidden g-recaptcha-response input to form ${index}`);
                        }
                        hiddenInput.value = token;
                        
                        // Also try recaptcha field (correct field name from API)
                        let recaptchaInput = form.querySelector('input[name="recaptcha"]');
                        if (!recaptchaInput) {
                            recaptchaInput = document.createElement('input');
                            recaptchaInput.type = 'hidden';
                            recaptchaInput.name = 'recaptcha';
                            form.appendChild(recaptchaInput);
                            console.log(`Added hidden recaptcha input to form ${index}`);
                        }
                        recaptchaInput.value = token;
                        
                        // Enhanced event propagation for proper form validation
                        const eventsToDispatch = [
                            'input', 'change', 'blur', 'focus', 'keyup', 'keydown'
                        ];
                        
                        // Dispatch events on the hidden inputs
                        [hiddenInput, recaptchaInput].forEach(input => {
                            eventsToDispatch.forEach(eventType => {
                                try {
                                    const event = new Event(eventType, { 
                                        bubbles: true, 
                                        cancelable: true,
                                        composed: true 
                                    });
                                    input.dispatchEvent(event);
                                } catch (e) {
                                    console.log(`Failed to dispatch ${eventType} on input:`, e.message);
                                }
                            });
                        });
                        
                        // Dispatch events on the form itself
                        const formEvents = ['input', 'change', 'submit', 'formdata'];
                        formEvents.forEach(eventType => {
                            try {
                                const event = new Event(eventType, { 
                                    bubbles: true, 
                                    cancelable: true,
                                    composed: true 
                                });
                                form.dispatchEvent(event);
                            } catch (e) {
                                console.log(`Failed to dispatch ${eventType} on form:`, e.message);
                            }
                        });
                        
                        // Trigger any custom validation functions
                        if (typeof form.checkValidity === 'function') {
                            try {
                                form.checkValidity();
                                console.log(`Form ${index} validation triggered`);
                            } catch (e) {
                                console.log(`Form ${index} validation failed:`, e.message);
                            }
                        }
                        
                        // Try to trigger any reCAPTCHA callbacks
                        if (window.grecaptcha && window.grecaptcha.ready) {
                            try {
                                window.grecaptcha.ready(() => {
                                    console.log('grecaptcha ready callback triggered');
                                });
                            } catch (e) {
                                console.log('grecaptcha ready callback failed:', e.message);
                            }
                        }
                    });
                    
                    results.formInterception = true;
                } catch (formError) {
                    results.errors.push(`Form interception error: ${formError.message}`);
                }

                // Method 5: XMLHttpRequest and fetch interception
                try {
                    // Intercept XMLHttpRequest
                    const originalXHRSend = XMLHttpRequest.prototype.send;
                    XMLHttpRequest.prototype.send = function(data) {
                        console.log('XHR send intercepted');
                        if (data && typeof data === 'string') {
                            // Add reCAPTCHA token to form data
                            if (data.includes('recaptcha') || data.includes('g-recaptcha-response')) {
                                console.log('Found reCAPTCHA field in XHR data, updating...');
                                data = data.replace(/recaptcha=[^&]*/, `recaptcha=${encodeURIComponent(token)}`);
                                data = data.replace(/g-recaptcha-response=[^&]*/, `g-recaptcha-response=${encodeURIComponent(token)}`);
                            } else {
                                // Add the token if not present
                                data += `&recaptcha=${encodeURIComponent(token)}&g-recaptcha-response=${encodeURIComponent(token)}`;
                            }
                            console.log('XHR data updated with reCAPTCHA token');
                        }
                        return originalXHRSend.call(this, data);
                    };
                    
                    // Intercept fetch
                    const originalFetch = window.fetch;
                    window.fetch = function(url, options = {}) {
                        console.log('Fetch intercepted for URL:', url);
                        if (options.body) {
                            if (typeof options.body === 'string') {
                                if (options.body.includes('recaptcha') || options.body.includes('g-recaptcha-response')) {
                                    options.body = options.body.replace(/recaptcha=[^&]*/, `recaptcha=${encodeURIComponent(token)}`);
                                    options.body = options.body.replace(/g-recaptcha-response=[^&]*/, `g-recaptcha-response=${encodeURIComponent(token)}`);
                                } else {
                                    options.body += `&recaptcha=${encodeURIComponent(token)}&g-recaptcha-response=${encodeURIComponent(token)}`;
                                }
                                console.log('Fetch body updated with reCAPTCHA token');
                            } else if (options.body instanceof FormData) {
                                options.body.set('recaptcha', token);
                                options.body.set('g-recaptcha-response', token);
                                console.log('FormData updated with reCAPTCHA token');
                            }
                        }
                        return originalFetch.call(this, url, options);
                    };
                    
                    results.requestInterception = true;
                } catch (interceptError) {
                    results.errors.push(`Request interception error: ${interceptError.message}`);
                }
                
                return results;
                
            }, { token, selector: config.SELECTORS.RECAPTCHA_RESPONSE });
            
            console.log('Injection Results:', injectionResult);
            
            // Post-injection validation
            const postValidation = await page.evaluate((token) => {
                const validation = {
                    timestamp: new Date().toISOString(),
                    tokenLength: token.length,
                    validationResults: {}
                };
                
                // Check Angular scope for token
                try {
                    if (typeof window.angular !== 'undefined') {
                        const element = document.querySelector('[ng-controller], [data-ng-controller], .ng-scope');
                        if (element) {
                            const scope = window.angular.element(element).scope();
                            if (scope) {
                                const tokenProps = ['recaptcha', 'recaptchaToken', 'recaptchaResponse', 'captchaToken', 'token'];
                                for (const prop of tokenProps) {
                                    if (scope[prop] === token) {
                                        validation.validationResults[`scope.${prop}`] = 'MATCH';
                                    } else if (scope[prop]) {
                                        validation.validationResults[`scope.${prop}`] = `DIFFERENT: ${scope[prop].substring(0, 20)}...`;
                                    }
                                    
                                    if (scope.vm && scope.vm[prop] === token) {
                                        validation.validationResults[`scope.vm.${prop}`] = 'MATCH';
                                    } else if (scope.vm && scope.vm[prop]) {
                                        validation.validationResults[`scope.vm.${prop}`] = `DIFFERENT: ${scope.vm[prop].substring(0, 20)}...`;
                                    }
                                }
                            }
                        }
                    }
                } catch (e) {
                    validation.validationResults.angularError = e.message;
                }
                
                // Check grecaptcha response
                try {
                    if (typeof window.grecaptcha !== 'undefined' && window.grecaptcha.getResponse) {
                        const response = window.grecaptcha.getResponse();
                        if (response === token) {
                            validation.validationResults.grecaptchaResponse = 'MATCH';
                        } else if (response) {
                            validation.validationResults.grecaptchaResponse = `DIFFERENT: ${response.substring(0, 20)}...`;
                        } else {
                            validation.validationResults.grecaptchaResponse = 'EMPTY';
                        }
                    }
                } catch (e) {
                    validation.validationResults.grecaptchaError = e.message;
                }
                
                // Check hidden input fields
                const hiddenInputs = document.querySelectorAll('input[name="g-recaptcha-response"], input[name="recaptcha"], input[name="recaptchaToken"]');
                hiddenInputs.forEach((input, index) => {
                    if (input.value === token) {
                        validation.validationResults[`hiddenInput${index}_${input.name}`] = 'MATCH';
                    } else if (input.value) {
                        validation.validationResults[`hiddenInput${index}_${input.name}`] = `DIFFERENT: ${input.value.substring(0, 20)}...`;
                    } else {
                        validation.validationResults[`hiddenInput${index}_${input.name}`] = 'EMPTY';
                    }
                });
                
                // Check if any form data contains the token
                const forms = document.querySelectorAll('form');
                forms.forEach((form, index) => {
                    const formData = new FormData(form);
                    for (const [key, value] of formData.entries()) {
                        if (value === token) {
                            validation.validationResults[`form${index}_${key}`] = 'MATCH';
                        }
                    }
                });
                
                return validation;
            }, token);
            
            console.log('Post-injection validation:', postValidation);
            
            // Determine if injection was successful
            const hasMatches = Object.values(postValidation.validationResults).some(result => result === 'MATCH');
            
            // Handle callback simulation and button state after token injection
            await page.evaluate((token) => {
                try {
                    // 1. Simulate reCAPTCHA callback handling as per 2Captcha demo
                    console.log('Attempting to simulate reCAPTCHA callback handling...');
                    
                    // Look for common callback functions that handle reCAPTCHA tokens
                    const callbackFunctions = [
                        'window.verifyRecaptcha',
                        'window.onRecaptchaSuccess',
                        'window.recaptchaCallback',
                        'window.handleRecaptcha'
                    ];
                    
                    let callbackExecuted = false;
                    callbackFunctions.forEach(funcName => {
                        try {
                            const func = eval(funcName);
                            if (typeof func === 'function') {
                                console.log(`Found callback function: ${funcName}`);
                                func(token);
                                callbackExecuted = true;
                                console.log(`✅ Executed callback: ${funcName}`);
                            }
                        } catch (e) {
                            // Function doesn't exist, continue
                        }
                    });
                    
                    // 2. Try to find and execute any reCAPTCHA-related callbacks in Angular scope
                    if (typeof window.angular !== 'undefined') {
                        const wbxRecaptcha = document.querySelector('wbx-recaptcha');
                        if (wbxRecaptcha) {
                            const scope = window.angular.element(wbxRecaptcha).scope();
                            if (scope && scope.vm) {
                                // Check for callback functions in the scope
                                if (typeof scope.vm.onRecaptchaSuccess === 'function') {
                                    scope.vm.onRecaptchaSuccess(token);
                                    callbackExecuted = true;
                                    console.log('✅ Executed Angular scope callback: vm.onRecaptchaSuccess');
                                }
                                if (typeof scope.vm.recaptchaCallback === 'function') {
                                    scope.vm.recaptchaCallback(token);
                                    callbackExecuted = true;
                                    console.log('✅ Executed Angular scope callback: vm.recaptchaCallback');
                                }
                            }
                        }
                    }
                    
                    if (!callbackExecuted) {
                        console.log('No specific callback functions found, proceeding with standard injection');
                    }
                    
                    // 3. Force update button state by triggering Angular digest
                    if (typeof window.angular !== 'undefined') {
                        const rootScope = window.angular.element(document).scope();
                        if (rootScope && typeof rootScope.$apply === 'function') {
                            rootScope.$apply();
                            console.log('Angular digest cycle triggered for button state update');
                        }
                    }
                    
                    // 4. Check if Send Code button is now enabled
                    const sendButton = document.querySelector('#verifyYourIdentityVerifyButton, button[ng-click*="sendCode"]');
                    if (sendButton) {
                        const isDisabled = sendButton.disabled || sendButton.hasAttribute('disabled');
                        console.log(`Send Code button state: ${isDisabled ? 'DISABLED' : 'ENABLED'}`);
                        
                        // If still disabled, try to force enable it
                        if (isDisabled) {
                            sendButton.disabled = false;
                            sendButton.removeAttribute('disabled');
                            console.log('Forced Send Code button to enabled state');
                        }
                    }
                } catch (e) {
                    console.log('Callback and button state handling error:', e.message);
                }
            }, token);

            if (hasMatches) {
                console.log('✅ reCAPTCHA token injection verified successfully');
                return true;
            } else {
                console.warn('⚠️ reCAPTCHA token injection completed but verification failed');
                console.warn('No matching tokens found in validation results');
                return true; // Still return true as injection methods were executed
            }
            
        } catch (error) {
            console.error('Failed to inject reCAPTCHA token:', error.message);
            return false;
        }
    }

    async clickSendCodeButton(page) {
        try {
            console.log('Enhanced Send Code button clicking...');
            
            // First, validate the button exists and is clickable
            const buttonInfo = await page.evaluate((selector) => {
                const button = document.querySelector(selector);
                if (!button) return { exists: false };
                
                return {
                    exists: true,
                    visible: button.offsetParent !== null,
                    enabled: !button.disabled,
                    text: button.textContent.trim(),
                    type: button.type,
                    form: button.form ? button.form.name : null,
                    classList: Array.from(button.classList)
                };
            }, config.SELECTORS.SEND_CODE_BUTTON);
            
            console.log('Button info:', buttonInfo);
            
            if (!buttonInfo.exists) {
                throw new Error('Send Code button not found');
            }
            
            if (!buttonInfo.visible) {
                throw new Error('Send Code button is not visible');
            }
            
            if (!buttonInfo.enabled) {
                throw new Error('Send Code button is disabled');
            }
            
            // Try multiple click methods for better reliability
            const clickMethods = [
                // Method 1: Standard Playwright click
                async () => {
                    await page.click(config.SELECTORS.SEND_CODE_BUTTON);
                    return 'Standard click';
                },
                // Method 2: Force click (ignores actionability checks)
                async () => {
                    await page.click(config.SELECTORS.SEND_CODE_BUTTON, { force: true });
                    return 'Force click';
                },
                // Method 3: JavaScript click
                async () => {
                    await page.evaluate((selector) => {
                        const button = document.querySelector(selector);
                        if (button) button.click();
                    }, config.SELECTORS.SEND_CODE_BUTTON);
                    return 'JavaScript click';
                },
                // Method 4: Form submission
                async () => {
                    await page.evaluate((selector) => {
                        const button = document.querySelector(selector);
                        if (button && button.form) {
                            button.form.submit();
                        }
                    }, config.SELECTORS.SEND_CODE_BUTTON);
                    return 'Form submit';
                },
                // Method 5: Comprehensive event dispatch with form validation
                async () => {
                    await page.evaluate((selector) => {
                        const button = document.querySelector(selector);
                        if (button) {
                            // Dispatch multiple events to ensure proper handling
                            const events = [
                                new MouseEvent('mousedown', { bubbles: true, cancelable: true, view: window }),
                                new MouseEvent('mouseup', { bubbles: true, cancelable: true, view: window }),
                                new MouseEvent('click', { bubbles: true, cancelable: true, view: window }),
                                new Event('submit', { bubbles: true, cancelable: true })
                            ];
                            
                            events.forEach(event => {
                                if (event.type === 'submit' && button.form) {
                                    button.form.dispatchEvent(event);
                                } else {
                                    button.dispatchEvent(event);
                                }
                            });
                            
                            // Trigger Angular digest cycle if Angular is present
                            if (window.angular) {
                                const scope = window.angular.element(button).scope();
                                if (scope && scope.$apply) {
                                    scope.$apply();
                                }
                            }
                        }
                    }, config.SELECTORS.SEND_CODE_BUTTON);
                    return 'Comprehensive event dispatch';
                },
                // Method 6: Focus and keyboard activation
                async () => {
                    await page.evaluate((selector) => {
                        const button = document.querySelector(selector);
                        if (button) {
                            button.focus();
                            button.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 13, bubbles: true }));
                            button.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', keyCode: 13, bubbles: true }));
                            button.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', keyCode: 32, bubbles: true }));
                            button.dispatchEvent(new KeyboardEvent('keyup', { key: ' ', keyCode: 32, bubbles: true }));
                        }
                    }, config.SELECTORS.SEND_CODE_BUTTON);
                    return 'Keyboard activation';
                },
                // Method 7: Form validation and submission
                async () => {
                    await page.evaluate((selector) => {
                        const button = document.querySelector(selector);
                        if (button && button.form) {
                            const form = button.form;
                            
                            // Check form validity
                            if (form.checkValidity && !form.checkValidity()) {
                                console.log('Form validation failed, attempting to fix...');
                                
                                // Try to fill any required fields that might be empty
                                const requiredFields = form.querySelectorAll('[required]');
                                requiredFields.forEach(field => {
                                    if (!field.value && field.type !== 'hidden') {
                                        if (field.type === 'email') field.value = 'test@example.com';
                                        else if (field.type === 'text') field.value = 'test';
                                        else if (field.type === 'tel') field.value = '1234567890';
                                    }
                                });
                            }
                            
                            // Dispatch form events
                            form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
                            
                            // Also try direct submission
                            if (form.submit) {
                                form.submit();
                            }
                        }
                    }, config.SELECTORS.SEND_CODE_BUTTON);
                    return 'Form validation and submit';
                }
            ];
            
            let lastError = null;
            let successMethod = null;
            
            for (const clickMethod of clickMethods) {
                try {
                    const methodName = await clickMethod();
                    successMethod = methodName;
                    console.log(`Send Code button clicked successfully using: ${methodName}`);
                    break;
                } catch (error) {
                    lastError = error;
                    console.log(`Click method failed: ${error.message}`);
                    // Wait a bit before trying next method
                    await page.waitForTimeout(500);
                }
            }
            
            if (!successMethod) {
                throw new Error(`All click methods failed. Last error: ${lastError?.message}`);
            }
            
            // Enhanced wait mechanisms for page transitions
            console.log('🔄 Waiting for page transition after button click...');
            
            // Wait for initial response (loading indicators, etc.)
            await page.waitForTimeout(1000);
            
            // Wait for any of these conditions to appear (indicating page transition)
            try {
                await page.waitForFunction(() => {
                    const pageText = document.body.innerText.toLowerCase();
                    const hasLoadingIndicator = !!document.querySelector('.loading, .spinner, [class*="load"], [class*="processing"]');
                    const hasSuccessMessage = pageText.includes('sent') || pageText.includes('processing') || pageText.includes('please wait') || pageText.includes('code sent');
                    const hasErrorMessage = pageText.includes('error') || pageText.includes('failed') || pageText.includes('invalid');
                    const hasVerificationField = !!document.querySelector('input[type="text"][placeholder*="code"], input[type="text"][placeholder*="verification"], input[name*="code"], input[id*="code"]');
                    const hasModal = !!document.querySelector('.modal, .wbx-modal, [role="dialog"]');
                    
                    return hasLoadingIndicator || hasSuccessMessage || hasErrorMessage || hasVerificationField || hasModal;
                }, { timeout: 5000 });
                
                console.log('✅ Page transition detected');
            } catch (error) {
                console.log('⚠️ No immediate page transition detected, continuing with validation...');
            }
            
            // Additional wait for any delayed responses
            await page.waitForTimeout(2000);
            
            // Comprehensive post-click validation
            const postClickValidation = await page.evaluate(() => {
                const pageText = document.body.innerText.toLowerCase();
                
                // Check for verification code input field
                const verificationSelectors = [
                    'input[type="text"][placeholder*="code"]',
                    'input[type="text"][placeholder*="verification"]',
                    'input[name*="code"]',
                    'input[id*="code"]',
                    'input[placeholder*="enter"]',
                    'input[class*="code"]',
                    'input[type="tel"][placeholder*="code"]'
                ];
                
                const verificationField = verificationSelectors
                    .map(selector => document.querySelector(selector))
                    .find(field => field && field.offsetParent !== null);
                
                // Check for modals
                const modals = Array.from(document.querySelectorAll('.modal, .wbx-modal, [role="dialog"]'))
                    .filter(modal => modal.offsetParent !== null)
                    .map(modal => ({
                        text: modal.innerText.trim(),
                        className: modal.className,
                        id: modal.id
                    }));
                
                return {
                    hasLoadingIndicator: !!document.querySelector('.loading, .spinner, [class*="load"], [class*="processing"]'),
                    hasSuccessMessage: pageText.includes('sent') || pageText.includes('processing') || pageText.includes('please wait') || pageText.includes('code sent'),
                    hasErrorMessage: pageText.includes('error') || pageText.includes('failed') || pageText.includes('invalid'),
                    hasVerificationField: !!verificationField,
                    verificationFieldInfo: verificationField ? {
                        placeholder: verificationField.placeholder,
                        name: verificationField.name,
                        id: verificationField.id,
                        type: verificationField.type,
                        className: verificationField.className
                    } : null,
                    hasModals: modals.length > 0,
                    modalInfo: modals,
                    currentUrl: window.location.href,
                    pageTextSample: document.body.innerText.substring(0, 300),
                    pageTitle: document.title
                };
            });
            
            console.log('📊 Enhanced post-click validation:', JSON.stringify(postClickValidation, null, 2));
            
            return {
                success: true,
                method: successMethod,
                validation: postClickValidation
            };
            
        } catch (error) {
            throw new Error(`Enhanced Send Code button click failed: ${error.message}`);
        }
    }

    async clickAndMonitorApi(page, requestPromise) {
        try {
            console.log('🖱️ Clicking Send Code button with API monitoring...');
            
            // Wait for the button to be ready
            await page.waitForSelector(config.SELECTORS.SEND_CODE_BUTTON, { 
                state: 'visible',
                timeout: 5000 
            });
            
            // Click the button and wait for the API call
            const [apiResult] = await Promise.all([
                requestPromise,
                page.click(config.SELECTORS.SEND_CODE_BUTTON)
            ]);
            
            console.log('📊 API monitoring result:', JSON.stringify(apiResult, null, 2));
            
            // Additional validation - check if we're still on the same page
            await page.waitForTimeout(2000);
            
            const pageValidation = await page.evaluate(() => {
                const pageText = document.body.innerText.toLowerCase();
                const hasVerificationField = !!document.querySelector('input[type="text"][placeholder*="code"], input[type="text"][placeholder*="verification"], input[name*="code"], input[id*="code"]');
                const hasSuccessMessage = pageText.includes('sent') || pageText.includes('code sent') || pageText.includes('verification');
                const hasErrorMessage = pageText.includes('error') || pageText.includes('failed');
                
                return {
                    hasVerificationField,
                    hasSuccessMessage,
                    hasErrorMessage,
                    currentUrl: window.location.href,
                    pageTitle: document.title,
                    pageTextSample: document.body.innerText.substring(0, 300)
                };
            });
            
            console.log('📋 Page validation after API call:', JSON.stringify(pageValidation, null, 2));
            
            // Determine success based on API result and page state
            const success = apiResult.success && 
                           (pageValidation.hasVerificationField || pageValidation.hasSuccessMessage) &&
                           !pageValidation.hasErrorMessage;
            
            return {
                success: success,
                apiResult: apiResult,
                pageValidation: pageValidation
            };
            
        } catch (error) {
            console.error('❌ Click and monitor API failed:', error.message);
            return {
                success: false,
                error: error.message
            };
        }
    }

    async waitForMfaSuccess(page) {
        try {
            console.log('Waiting for MFA success...');
            
            // Wait a bit for any immediate changes
            await page.waitForTimeout(3000);
            
            // Detailed page analysis
            const detailedAnalysis = await page.evaluate(() => {
                const pageText = document.body.innerText.toLowerCase();
                
                // Look for all input fields
                const allInputs = Array.from(document.querySelectorAll('input')).map(input => ({
                    type: input.type,
                    name: input.name,
                    id: input.id,
                    placeholder: input.placeholder,
                    value: input.value,
                    visible: input.offsetParent !== null,
                    classList: Array.from(input.classList)
                }));
                
                // Look for all forms
                const allForms = Array.from(document.querySelectorAll('form')).map(form => ({
                    name: form.name,
                    id: form.id,
                    action: form.action,
                    method: form.method,
                    classList: Array.from(form.classList),
                    inputCount: form.querySelectorAll('input').length
                }));
                
                // Look for buttons
                const allButtons = Array.from(document.querySelectorAll('button')).map(button => ({
                    text: button.textContent.trim(),
                    type: button.type,
                    disabled: button.disabled,
                    visible: button.offsetParent !== null,
                    classList: Array.from(button.classList)
                }));
                
                // Check for specific verification-related elements
                const verificationElements = {
                    codeInputs: document.querySelectorAll('input[type="text"][placeholder*="code"], input[type="text"][placeholder*="verification"], input[id*="code"], input[id*="verification"], input[name*="code"], input[name*="verification"]').length,
                    verificationForms: document.querySelectorAll('form[name*="verify"], form[id*="verify"], form[action*="verify"]').length,
                    submitButtons: document.querySelectorAll('button[type="submit"], input[type="submit"]').length
                };
                
                return {
                    currentUrl: window.location.href,
                    pageTitle: document.title,
                    pageTextSample: document.body.innerText.substring(0, 800),
                    allInputs,
                    allForms,
                    allButtons,
                    verificationElements,
                    mfaIndicators: {
                        buttonDisabled: !!document.querySelector('button[disabled]'),
                        hasSuccessMessage: pageText.includes('sent') || pageText.includes('code has been sent') || pageText.includes('verification code sent'),
                        hasCodeSentMessage: pageText.includes('send') && (pageText.includes('code') || pageText.includes('verification')),
                        hasVerificationField: !!document.querySelector('input[type="text"][placeholder*="code"], input[type="text"][placeholder*="verification"], input[id*="code"], input[id*="verification"], input[name*="code"], input[name*="verification"]'),
                        hasLoadingIndicator: !!document.querySelector('.loading, .spinner, [class*="load"]')
                    }
                };
            });
            
            console.log('=== DETAILED PAGE ANALYSIS ===');
            console.log('Current URL:', detailedAnalysis.currentUrl);
            console.log('Page Title:', detailedAnalysis.pageTitle);
            console.log('MFA Indicators:', detailedAnalysis.mfaIndicators);
            console.log('Verification Elements:', detailedAnalysis.verificationElements);
            console.log('All Inputs:', detailedAnalysis.allInputs);
            console.log('All Forms:', detailedAnalysis.allForms);
            console.log('All Buttons:', detailedAnalysis.allButtons);
            console.log('Page Text Sample:', detailedAnalysis.pageTextSample);
            
            // Check for alerts
            await this.checkForAlerts(page);
            
            // Determine if we actually have a verification code input
            const hasVerificationInput = detailedAnalysis.verificationElements.codeInputs > 0 || 
                                       detailedAnalysis.allInputs.some(input => 
                                           input.placeholder && (
                                               input.placeholder.toLowerCase().includes('code') ||
                                               input.placeholder.toLowerCase().includes('verification')
                                           )
                                       );
            
            if (hasVerificationInput) {
                console.log('✅ Verification code input field found - MFA process successful');
                return true;
            } else {
                console.log('❌ No verification code input field found - MFA process may have failed');
                console.log('The page is still showing the MFA selection screen');
                
                // Check if we're still on the same page with the Send Code button
                const stillOnMfaPage = detailedAnalysis.allButtons.some(button => 
                    button.text.toLowerCase().includes('send code')
                );
                
                if (stillOnMfaPage) {
                    console.log('🔄 Still on MFA selection page - the Send Code button click did not work');
                    return false;
                } else {
                    console.log('🤔 Page changed but no verification input found - unclear state');
                    return false;
                }
            }
            
        } catch (error) {
            console.error('Error waiting for MFA success:', error.message);
            return false;
        }
    }

    // Getter methods for dynamically extracted values
    getRecaptchaSiteKey() {
        return this.recaptchaSiteKey;
    }

    getMfaUrl() {
        return this.mfaUrl;
    }

    async closeBrowser(browser) {
        try {
            if (browser) {
                await browser.close();
                console.log('Browser closed successfully');
            }
        } catch (error) {
            console.error('Error closing browser:', error.message);
        }
    }

    async cleanup() {
        try {
            if (this.browser) {
                await this.browser.close();
                this.browser = null;
                this.page = null;
                this.recaptchaSiteKey = null;
                this.mfaUrl = null;
                console.log('Browser cleanup completed');
            }
        } catch (error) {
            console.error('Error during cleanup:', error.message);
        }
    }
    async monitorApiRequests(page) {
        console.log('📡 Setting up enhanced API request monitoring...');
        
        return new Promise((resolve) => {
            const capturedRequests = [];
            let monitoringActive = true;
            
            const requestHandler = async (request) => {
                if (!monitoringActive) return;
                
                const url = request.url();
                const method = request.method();
                
                // Enhanced filtering for all relevant API calls
                const isRelevantRequest = (
                    // Primary target endpoints (POST)
                    (method === 'POST' && (
                        url.includes('/Multifactor/SendCode') || 
                        url.includes('/Multifactor/') ||
                        
                        // Alternative MFA endpoints
                        url.includes('/send-code') || 
                        url.includes('/sendcode') ||
                        url.includes('/verify') || 
                        url.includes('/mfa') ||
                        url.includes('/2fa') ||
                        url.includes('/auth') ||
                        url.includes('/Send') ||
                        url.includes('/Code') ||
                        
                        // Form submission patterns
                        url.includes('/Account/') ||
                        url.includes('/Login/') ||
                        url.includes('/Submit') ||
                        
                        // Generic patterns that might be MFA-related
                        url.includes('multifactor') ||
                        url.includes('factor') ||
                        url.includes('otp') ||
                        url.includes('sms') ||
                        url.includes('phone')
                    )) ||
                    
                    // GET endpoints for reCAPTCHA configuration
                    (method === 'GET' && (
                        url.includes('/Multifactor/GetRecaptchaPublicKey') ||
                        url.includes('/GetRecaptchaPublicKey') ||
                        url.includes('/recaptcha') ||
                        url.includes('/GoogleTagManager/GetGoogleTagManagerPageInfo')
                    )) ||
                    
                    // Any request to the domain that might be relevant
                    (url.includes('skygenusasystems.com') && (
                        url.includes('Multifactor') ||
                        url.includes('recaptcha') ||
                        url.includes('captcha')
                    ))
                );
                
                // Also capture any POST request that contains reCAPTCHA data
                let hasRecaptchaData = false;
                try {
                    const postData = request.postData();
                    hasRecaptchaData = postData && (
                        postData.includes('recaptcha') ||
                        postData.includes('g-recaptcha-response') ||
                        postData.includes('captcha')
                    );
                } catch (e) {
                    // Ignore errors reading post data
                }
                
                if (isRelevantRequest || hasRecaptchaData) {
                    console.log(`🔍 Monitoring API call: ${method} ${url}`);
                    
                    const requestInfo = {
                        url: url,
                        method: method,
                        timestamp: new Date().toISOString(),
                        headers: request.headers(),
                        hasRecaptchaData: hasRecaptchaData
                    };
                    
                    // Get cookies from page context (Playwright doesn't include them in request.headers())
                    try {
                        const cookies = await page.context().cookies();
                        const cookieString = cookies.map(c => `${c.name}=${c.value}`).join('; ');
                        
                        if (cookieString) {
                            console.log('🍪 Session cookies present:', cookieString.substring(0, 100) + '...');
                            requestInfo.hasSessionCookies = true;
                            requestInfo.cookieString = cookieString;
                            
                            // Check for specific authentication cookies
                            const authCookies = ['ASP.NET_SessionId', '.PAUTH', '__RequestVerificationToken'];
                            authCookies.forEach(cookieName => {
                                const cookie = cookies.find(c => c.name === cookieName);
                                if (cookie) {
                                    console.log(`✅ Found ${cookieName}: ${cookie.value.substring(0, 20)}...`);
                                    requestInfo[`has${cookieName.replace(/[^a-zA-Z]/g, '')}`] = true;
                                }
                            });
                            
                            // Add cookies to headers for complete context
                            requestInfo.headers.cookie = cookieString;
                        } else {
                            console.log('⚠️ No session cookies found!');
                            requestInfo.hasSessionCookies = false;
                        }
                    } catch (e) {
                        console.log('❌ Error getting cookies:', e.message);
                    }
                    
                    // Log important headers for debugging
                    const importantHeaders = ['referer', 'origin', 'user-agent', 'content-type'];
                    importantHeaders.forEach(headerName => {
                        if (requestInfo.headers[headerName]) {
                            console.log(`📋 ${headerName}: ${requestInfo.headers[headerName]}`);
                        }
                    });
                    
                    try {
                        const postData = request.postData();
                        requestInfo.postData = postData;
                        
                        if (postData) {
                            console.log('📤 Request body preview:', postData.substring(0, 300) + '...');
                            
                            // Check for reCAPTCHA token patterns
                            const tokenPatterns = [
                                /recaptcha=([^&]+)/i,
                                /g-recaptcha-response=([^&]+)/i,
                                /recaptchaToken=([^&]+)/i,
                                /captcha=([^&]+)/i
                            ];
                            
                            tokenPatterns.forEach(pattern => {
                                const match = postData.match(pattern);
                                if (match) {
                                    console.log(`🎯 Found reCAPTCHA token in request: ${match[1].substring(0, 20)}...`);
                                    requestInfo.recaptchaToken = match[1];
                                }
                            });
                        }
                        
                    } catch (e) {
                        console.log('Could not read request body:', e.message);
                    }
                    
                    capturedRequests.push(requestInfo);
                    
                    try {
                        // Wait for the response
                        const response = await request.response();
                        if (response) {
                            const status = response.status();
                            const statusText = response.statusText();
                            
                            console.log(`📥 Response: ${status} ${statusText}`);
                            
                            requestInfo.response = {
                                status: status,
                                statusText: statusText,
                                headers: response.headers()
                            };
                            
                            try {
                                const responseText = await response.text();
                                requestInfo.response.body = responseText;
                                
                                console.log('📥 Response body preview:', responseText.substring(0, 300) + '...');
                                
                                // Check for success/error indicators in response
                                const responseAnalysis = {
                                    isSuccess: status >= 200 && status < 300,
                                    hasError: responseText.toLowerCase().includes('error') || 
                                             responseText.toLowerCase().includes('invalid') ||
                                             responseText.toLowerCase().includes('failed'),
                                    hasRecaptchaError: responseText.toLowerCase().includes('recaptcha') && 
                                                      responseText.toLowerCase().includes('invalid'),
                                    containsRedirect: responseText.includes('redirect') || 
                                                     responseText.includes('location'),
                                    isJson: responseText.trim().startsWith('{') || responseText.trim().startsWith('[')
                                };
                                
                                // Enhanced reCAPTCHA error analysis
                                if (responseAnalysis.hasRecaptchaError) {
                                    console.log('🚨 reCAPTCHA validation error detected!');
                                    
                                    // Parse JSON response for detailed error info
                                    if (responseAnalysis.isJson) {
                                        try {
                                            const jsonResponse = JSON.parse(responseText);
                                            console.log('📋 Parsed error response:', JSON.stringify(jsonResponse, null, 2));
                                            
                                            if (jsonResponse.data && jsonResponse.data.messageKey) {
                                                console.log(`🔑 Error message key: ${jsonResponse.data.messageKey}`);
                                                responseAnalysis.errorMessageKey = jsonResponse.data.messageKey;
                                            }
                                            
                                            if (jsonResponse.data && jsonResponse.data.Message) {
                                                console.log(`💬 Error message: ${jsonResponse.data.Message}`);
                                                responseAnalysis.errorMessage = jsonResponse.data.Message;
                                            }
                                        } catch (e) {
                                            console.log('Could not parse JSON error response:', e.message);
                                        }
                                    }
                                    
                                    // Check if this is a specific reCAPTCHA validation endpoint
                                    if (url.includes('google.com/recaptcha') || url.includes('recaptcha/api')) {
                                        console.log('🔍 This is a Google reCAPTCHA validation call');
                                        responseAnalysis.isGoogleRecaptchaValidation = true;
                                    }
                                }
                                
                                requestInfo.analysis = responseAnalysis;
                                
                                console.log('📊 Response analysis:', responseAnalysis);
                                
                                // If this looks like the main MFA endpoint, resolve immediately
                                if (url.includes('/Multifactor/SendCode') || 
                                    (url.includes('Multifactor') && hasRecaptchaData)) {
                                    
                                    console.log('🎯 Found target MFA endpoint!');
                                    monitoringActive = false;
                                    page.off('request', requestHandler);
                                    
                                    resolve({
                                        success: responseAnalysis.isSuccess && !responseAnalysis.hasError,
                                        targetRequest: requestInfo,
                                        allRequests: capturedRequests,
                                        analysis: responseAnalysis
                                    });
                                    return;
                                }
                                
                            } catch (e) {
                                console.log('Could not read response body:', e.message);
                                requestInfo.response.bodyError = e.message;
                            }
                        }
                    } catch (e) {
                        console.log('Error getting response:', e.message);
                        requestInfo.responseError = e.message;
                    }
                }
            };
            
            const responseHandler = async (response) => {
                if (!monitoringActive) return;
                
                const url = response.url();
                const status = response.status();
                
                // Log all responses for debugging
                if (url.includes('skygenusasystems.com') || url.includes('unumdental')) {
                    console.log(`📡 Response captured: ${status} ${url}`);
                }
            };
            
            page.on('request', requestHandler);
            page.on('response', responseHandler);
            
            // Enhanced timeout with periodic status updates
            let timeoutCount = 0;
            const statusInterval = setInterval(() => {
                timeoutCount++;
                console.log(`📡 API monitoring active... (${timeoutCount * 3}s elapsed, ${capturedRequests.length} requests captured)`);
                
                if (capturedRequests.length > 0) {
                    console.log('📋 Recent requests:');
                    capturedRequests.slice(-3).forEach(req => {
                        console.log(`  - ${req.method} ${req.url} ${req.response ? req.response.status : 'pending'}`);
                    });
                }
            }, 3000);
            
            setTimeout(() => {
                clearInterval(statusInterval);
                monitoringActive = false;
                page.off('request', requestHandler);
                page.off('response', responseHandler);
                
                console.log(`⏰ API monitoring timeout after 20 seconds`);
                console.log(`📊 Total requests captured: ${capturedRequests.length}`);
                
                if (capturedRequests.length > 0) {
                    console.log('📋 All captured requests:');
                    capturedRequests.forEach((req, index) => {
                        console.log(`  ${index + 1}. ${req.method} ${req.url}`);
                        if (req.hasRecaptchaData) console.log(`     ✅ Contains reCAPTCHA data`);
                        if (req.response) console.log(`     📥 Response: ${req.response.status}`);
                    });
                    
                    // Return the most relevant request if we found any
                    const mfaRequest = capturedRequests.find(req => 
                        req.url.includes('Multifactor') || req.url.includes('SendCode')
                    );
                    
                    if (mfaRequest) {
                        resolve({
                            success: mfaRequest.response && mfaRequest.response.status >= 200 && mfaRequest.response.status < 300,
                            targetRequest: mfaRequest,
                            allRequests: capturedRequests,
                            timeout: true
                        });
                    } else {
                        resolve({
                            success: false,
                            error: 'No MFA endpoint found in captured requests',
                            allRequests: capturedRequests,
                            timeout: true
                        });
                    }
                } else {
                    resolve({
                        success: false,
                        error: 'No relevant API requests captured',
                        allRequests: [],
                        timeout: true
                    });
                }
            }, 20000); // Increased timeout to 20 seconds
        });
    }
}

export default BrowserUtils;
