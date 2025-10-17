import { chromium } from 'playwright';
import constants from '../config/constants.js';

const { SELECTORS, TIMEOUTS } = constants;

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
        await page.waitForSelector(SELECTORS.USERNAME_INPUT, { timeout: 10000 });
        await page.fill(SELECTORS.USERNAME_INPUT, username);
        
        // Wait for and fill password
        await page.waitForSelector(SELECTORS.PASSWORD_INPUT, { timeout: 10000 });
        await page.fill(SELECTORS.PASSWORD_INPUT, password);
        
        // Click login button
        await page.waitForSelector(SELECTORS.LOGIN_SUBMIT_BUTTON, { timeout: 10000 });
        await page.click(SELECTORS.LOGIN_SUBMIT_BUTTON);
        
        // Wait for navigation
        await page.waitForNavigation({ waitUntil: 'networkidle', timeout: 15000 });
        
        return { success: true };
        
    } catch (error) {
        return { success: false, error: error.message };
    }
}

// Extract reCAPTCHA sitekey and additional parameters from the page
async function extractSitekey(page) {
    try {
        console.log('🔍 Extracting reCAPTCHA sitekey and parameters...');
        
        // Wait for potential reCAPTCHA elements to load
        try {
            await page.waitForSelector('[data-sitekey], script', { timeout: 5000 });
        } catch (e) {
            console.log('⚠️ No reCAPTCHA elements found immediately, proceeding with extraction...');
        }
        
        const result = await page.evaluate(() => {
            const debug = [];
            const params = {
                sitekey: null,
                pageAction: null,
                isEnterprise: false,
                apiDomain: null
            };
            debug.push('🔍 Debug: Looking for reCAPTCHA elements and parameters...');
            
            // Method 1: Use findRecaptchaClients function (from 2captcha documentation)
            function findRecaptchaClients() { 
                // eslint-disable-next-line camelcase 
                if (typeof (___grecaptcha_cfg) !== 'undefined') { 
                    // eslint-disable-next-line camelcase, no-undef 
                    return Object.entries(___grecaptcha_cfg.clients).map(([cid, client]) => { 
                        const data = { id: cid, version: cid >= 10000 ? 'V3' : 'V2' }; 
                        const objects = Object.entries(client).filter(([_, value]) => value && typeof value === 'object'); 
            
                        objects.forEach(([toplevelKey, toplevel]) => { 
                            const found = Object.entries(toplevel).find(([_, value]) => ( 
                                value && typeof value === 'object' && 'sitekey' in value && 'size' in value 
                            )); 
                        
                            if (typeof toplevel === 'object' && toplevel instanceof HTMLElement && toplevel['tagName'] === 'DIV'){ 
                                data.pageurl = toplevel.baseURI; 
                            } 
                            
                            if (found) { 
                                const [sublevelKey, sublevel] = found; 
                                data.sitekey = sublevel.sitekey; 
                                const callbackKey = data.version === 'V2' ? 'callback' : 'promise-callback'; 
                                const callback = sublevel[callbackKey]; 
                                if (!callback) { 
                                    data.callback = null; 
                                    data.function = null; 
                                } else { 
                                    data.function = callback; 
                                    const keys = [cid, toplevelKey, sublevelKey, callbackKey].map((key) => `['${key}']`).join(''); 
                                    data.callback = `___grecaptcha_cfg.clients${keys}`; 
                                } 
                            } 
                        }); 
                        return data; 
                    }); 
                } 
                return []; 
            }
            
            try {
                const clients = findRecaptchaClients();
                debug.push(`Found ${clients.length} reCAPTCHA clients using findRecaptchaClients`);
                for (const client of clients) {
                    debug.push(`Client ${client.id} (${client.version}): sitekey=${client.sitekey}, pageurl=${client.pageurl}`);
                    if (client.sitekey && client.sitekey.startsWith('6L')) {
                        debug.push(`✅ Found valid sitekey from client ${client.id}: ${client.sitekey}`);
                        params.sitekey = client.sitekey;
                        
                        // Extract additional parameters from client data
                        if (client.function && typeof client.function === 'string') {
                            // Check for action parameter in callback function
                            const actionMatch = client.function.match(/action['":\s]*['"]([\w-]+)['"]/i);
                            if (actionMatch) {
                                params.pageAction = actionMatch[1];
                                debug.push(`Found pageAction: ${params.pageAction}`);
                            }
                        }
                        
                        return { ...params, debug };
                    }
                }
            } catch (e) {
                debug.push(`Error in findRecaptchaClients: ${e.message}`);
            }
            
            // Check for enterprise and API domain indicators
            const allScripts = document.querySelectorAll('script');
            for (const script of allScripts) {
                const src = script.src || '';
                const content = script.textContent || script.innerHTML || '';
                
                // Check for enterprise
                if (src.includes('enterprise.js') || content.includes('grecaptcha.enterprise')) {
                    params.isEnterprise = true;
                    debug.push('✅ Detected reCAPTCHA Enterprise');
                }
                
                // Check for API domain
                if (src.includes('recaptcha.net') || content.includes('recaptcha.net')) {
                    params.apiDomain = 'recaptcha.net';
                    debug.push('✅ Detected recaptcha.net API domain');
                } else if (src.includes('google.com') || content.includes('google.com')) {
                    params.apiDomain = 'google.com';
                    debug.push('✅ Detected google.com API domain');
                }
                
                // Check for action parameter in scripts
                const actionMatch = content.match(/action['":\s]*['"]([\w-]+)['"]/i);
                if (actionMatch && !params.pageAction) {
                    params.pageAction = actionMatch[1];
                    debug.push(`Found pageAction in script: ${params.pageAction}`);
                }
            }
            
            // Method 2: Look for data-sitekey attribute
            const elements = document.querySelectorAll('[data-sitekey]');
            debug.push(`Found ${elements.length} elements with data-sitekey attribute`);
            for (const element of elements) {
                const key = element.getAttribute('data-sitekey');
                const action = element.getAttribute('data-action');
                debug.push(`Found data-sitekey: ${key}, data-action: ${action}`);
                if (key && key.startsWith('6L')) {
                    params.sitekey = key;
                    if (action && !params.pageAction) {
                        params.pageAction = action;
                        debug.push(`Found pageAction from data-action: ${action}`);
                    }
                    return { ...params, debug };
                }
            }
            
            // Method 3: Look in script tags
            const scripts = document.querySelectorAll('script');
            debug.push(`Found ${scripts.length} script tags`);
            let recaptchaScripts = 0;
            for (const script of scripts) {
                const content = script.textContent || script.innerHTML;
                if (content.includes('recaptcha') || content.includes('6L')) {
                    recaptchaScripts++;
                    debug.push(`Found reCAPTCHA-related script #${recaptchaScripts}: ${content.substring(0, 200)}...`);
                }
                const patterns = [
                    /['"](6L[a-zA-Z0-9_-]{38,40})['"]/, 
                    /sitekey['":\s]*['"](6L[a-zA-Z0-9_-]{38,40})['"]/, 
                    /data-sitekey['":\s]*['"](6L[a-zA-Z0-9_-]{38,40})['"]/, 
                    /grecaptcha\.execute\(['"](6L[a-zA-Z0-9_-]{38,40})['"]/, 
                ];
                
                for (const pattern of patterns) {
                    const match = content.match(pattern);
                    if (match && match[1]) {
                        params.sitekey = match[1];
                        return { ...params, debug };
                    }
                }
            }
            
            // Method 4: Check window.grecaptcha
            debug.push(`window.grecaptcha exists: ${!!window.grecaptcha}`);
            if (window.grecaptcha) {
                debug.push(`grecaptcha keys: ${Object.keys(window.grecaptcha)}`);
                if (window.grecaptcha._renderCalls) {
                    debug.push(`grecaptcha._renderCalls length: ${window.grecaptcha._renderCalls.length}`);
                    for (const call of window.grecaptcha._renderCalls) {
                        if (call.sitekey && call.sitekey.startsWith('6L')) {
                            params.sitekey = call.sitekey;
                            return { ...params, debug };
                        }
                    }
                }
            }
            
            // Method 5: Look for reCAPTCHA v3 patterns in global variables
            const globalVars = Object.keys(window);
            const recaptchaVars = globalVars.filter(key => 
                key.toLowerCase().includes('recaptcha') || 
                key.toLowerCase().includes('captcha') ||
                (window[key] && typeof window[key] === 'string' && window[key].startsWith('6L'))
            );
            debug.push(`Found potential reCAPTCHA global variables: ${recaptchaVars.join(', ')}`);
            
            for (const varName of recaptchaVars) {
                const value = window[varName];
                if (typeof value === 'string' && value.startsWith('6L')) {
                    debug.push(`Found sitekey in global variable ${varName}: ${value}`);
                    params.sitekey = value;
                    return { ...params, debug };
                }
            }
            
            // Method 4.5: Check ___grecaptcha_cfg specifically
            if (window.___grecaptcha_cfg) {
                debug.push(`___grecaptcha_cfg exists, checking for sitekey...`);
                try {
                    const cfg = window.___grecaptcha_cfg;
                    debug.push(`___grecaptcha_cfg keys: ${Object.keys(cfg)}`);
                    
                    // Check clients array for sitekey
                    if (cfg.clients) {
                        debug.push(`Found ${Object.keys(cfg.clients).length} clients in ___grecaptcha_cfg`);
                        for (const clientId in cfg.clients) {
                            const client = cfg.clients[clientId];
                            debug.push(`Client ${clientId} keys: ${Object.keys(client)}`);
                            
                            // Check for standard sitekey property
                            if (client.sitekey && client.sitekey.startsWith('6L')) {
                                debug.push(`Found sitekey in client ${clientId}: ${client.sitekey}`);
                                params.sitekey = client.sitekey;
                                return { ...params, debug };
                            }
                            
                            // Check all property values for sitekey pattern (obfuscated properties)
                            for (const prop in client) {
                                const value = client[prop];
                                debug.push(`Client ${clientId} property '${prop}': ${typeof value} = ${JSON.stringify(value)}`);
                                if (typeof value === 'string' && value.startsWith('6L') && value.length >= 40) {
                                    debug.push(`Found sitekey in client ${clientId} property '${prop}': ${value}`);
                                    params.sitekey = value;
                                    return { ...params, debug };
                                }
                            }
                        }
                    }
                    
                    // Check for sitekey in other locations within cfg
                    const searchInObject = (obj, path = '') => {
                        for (const key in obj) {
                            if (obj.hasOwnProperty(key)) {
                                const value = obj[key];
                                const currentPath = path ? `${path}.${key}` : key;
                                
                                if (typeof value === 'string' && value.startsWith('6L')) {
                                    debug.push(`Found sitekey at ${currentPath}: ${value}`);
                                    return value;
                                } else if (typeof value === 'object' && value !== null && path.split('.').length < 3) {
                                    const result = searchInObject(value, currentPath);
                                    if (result) return result;
                                }
                            }
                        }
                        return null;
                    };
                    
                    const foundSitekey = searchInObject(cfg);
                    if (foundSitekey) {
                        params.sitekey = foundSitekey;
                        return { ...params, debug };
                    }
                } catch (e) {
                    debug.push(`Error checking ___grecaptcha_cfg: ${e.message}`);
                }
            }
            
            // Method 6: Check for reCAPTCHA containers or forms
            const recaptchaContainers = document.querySelectorAll('[class*="recaptcha"], [id*="recaptcha"], .g-recaptcha');
            debug.push(`Found ${recaptchaContainers.length} potential reCAPTCHA containers`);
            
            return { ...params, debug };
        });
        
        // Method 7: Check for reCAPTCHA containers in DOM
        const containers = await page.$$eval('[class*="recaptcha"], [id*="recaptcha"], .g-recaptcha', elements => {
            return elements.map(el => ({
                tagName: el.tagName,
                className: el.className,
                id: el.id,
                dataset: Object.keys(el.dataset)
            }));
        }).catch(() => []);
        
        if (containers.length > 0) {
            result.debug.push(`Found ${containers.length} potential reCAPTCHA containers`);
        }

        // Print debug information
        result.debug.forEach(msg => console.log(msg));

        if (result.sitekey) {
            console.log(`✅ Found reCAPTCHA sitekey: ${result.sitekey}`);
            
            // Use fallback pageAction if not found
            if (!result.pageAction) {
                // Try common pageActions first
                const commonActions = ['submit', 'verify', 'login', 'homepage', ''];
                result.pageAction = 'submit'; // Most common action
                console.log(`🔄 Using common pageAction: ${result.pageAction} (will try alternatives if this fails)`);
            } else {
                console.log(`🔍 Found pageAction: ${result.pageAction}`);
            }
            
            console.log(`🔍 IsEnterprise: ${result.isEnterprise}`);
            console.log(`🔍 ApiDomain: ${result.apiDomain || 'Not found'}`);
            if (result.isEnterprise) console.log(`🏢 Detected Enterprise reCAPTCHA`);
            if (result.apiDomain) console.log(`🌐 API Domain: ${result.apiDomain}`);
            return result;
        }

        // Method 8: Check page source for sitekey patterns
        console.log('🔍 Checking page source for sitekey patterns...');
        const pageContent = await page.content();
        const sitekeyMatches = pageContent.match(/6L[a-zA-Z0-9_-]{38,}/g);
        if (sitekeyMatches && sitekeyMatches.length > 0) {
            console.log(`✅ Found sitekey patterns in page source: ${sitekeyMatches}`);
            return { 
                sitekey: sitekeyMatches[0], 
                pageAction: constants.RECAPTCHA_ACTION,
                isEnterprise: false,
                apiDomain: null
            };
        }

        // Method 9: Check for reCAPTCHA API calls in network or script loading
        console.log('🔍 Checking for reCAPTCHA API calls...');
        const apiMatches = pageContent.match(/recaptcha\/api2?\/anchor\?.*?k=([^&"']+)/g);
        if (apiMatches && apiMatches.length > 0) {
            const sitekey = apiMatches[0].match(/k=([^&"']+)/)?.[1];
            if (sitekey) {
                console.log(`✅ Found sitekey in API call: ${sitekey}`);
                return { 
                    sitekey,
                    pageAction: constants.RECAPTCHA_ACTION,
                    isEnterprise: false,
                    apiDomain: null
                };
            }
        }

        // Method 10: Check for alternative reCAPTCHA loading patterns
        console.log('🔍 Checking for alternative reCAPTCHA patterns...');
        const altMatches = pageContent.match(/grecaptcha\.render\([^,]*,\s*\{\s*[^}]*sitekey['"\s]*:\s*['"]([^'"]+)['"]/i);
        if (altMatches && altMatches[1]) {
            console.log(`✅ Found sitekey in render call: ${altMatches[1]}`);
            return { 
                sitekey: altMatches[1],
                pageAction: constants.RECAPTCHA_ACTION,
                isEnterprise: false,
                apiDomain: null
            };
        }

        console.log('❌ Could not extract reCAPTCHA sitekey');
        throw new Error('Could not extract reCAPTCHA sitekey');
        
    } catch (error) {
        console.error('❌ Error extracting sitekey:', error.message);
        return null;
    }
}

// Inject reCAPTCHA token into the page
async function injectRecaptchaToken(page, token) {
    try {
        console.log('💉 Injecting reCAPTCHA token...');
        console.log('🔑 Token to inject (preview):', token.substring(0, 50) + '...');
        console.log('🔑 Token length:', token.length);
        
        const result = await page.evaluate((token) => {
            let injected = false;
            let methods = [];
            
            // FIRST: Disable page's reCAPTCHA execution to prevent it from generating its own token
            if (window.grecaptcha) {
                // Override execute to prevent page from generating tokens
                const originalExecute = window.grecaptcha.execute;
                window.grecaptcha.execute = function() {
                    console.log('🚫 Blocked page reCAPTCHA execution - using our token instead');
                    return Promise.resolve(token);
                };
                methods.push('grecaptcha-execute-blocked');
            }
            
            // Method 1: Standard textarea injection
            const textareas = document.querySelectorAll([
                'textarea[name="g-recaptcha-response"]',
                'textarea#g-recaptcha-response',
                'textarea#g-recaptcha-response-100000',
                'textarea.g-recaptcha-response'
            ].join(','));
            
            for (const textarea of textareas) {
                textarea.value = token;
                textarea.style.display = 'block'; // Make visible for debugging
                
                // Dispatch events
                textarea.dispatchEvent(new Event('input', { bubbles: true }));
                textarea.dispatchEvent(new Event('change', { bubbles: true }));
                injected = true;
                methods.push('textarea');
            }
            
            // Method 2: Override grecaptcha.getResponse for all clients
            if (window.grecaptcha) {
                // Override the main getResponse function
                window.grecaptcha.getResponse = function(widgetId) {
                    return token;
                };
                
                // Also override for specific widget IDs if they exist
                if (window.___grecaptcha_cfg && window.___grecaptcha_cfg.clients) {
                    Object.keys(window.___grecaptcha_cfg.clients).forEach(clientId => {
                        const client = window.___grecaptcha_cfg.clients[clientId];
                        if (client && client.callback) {
                            // Override the client's callback to return our token
                            try {
                                const originalCallback = client.callback;
                                client.callback = function() {
                                    return token;
                                };
                            } catch (e) {
                                // Ignore callback override errors
                            }
                        }
                    });
                }
                
                injected = true;
                methods.push('grecaptcha');
            }
            
            // Method 3: Set multiple global variables that might be used
            window.recaptchaToken = token;
            window.captchaToken = token;
            window.gRecaptchaResponse = token;
            methods.push('globals');
            
            // Method 4: Comprehensive request interception (fetch, XMLHttpRequest, forms)
            console.log('🔧 Setting up comprehensive request interception...');
            
            // Override fetch
            const originalFetch = window.fetch;
            window.fetch = function(url, options) {
                if (url && url.includes('/Multifactor/SendCode')) {
                    console.log('🔍 FETCH: Intercepted SendCode request:', {
                        url: url,
                        method: options?.method,
                        headers: options?.headers,
                        bodyType: typeof options?.body,
                        bodyLength: options?.body?.length
                    });
                    
                    console.log('🔑 FETCH: Token being used:', token.substring(0, 50) + '...');
                    
                    if (options && options.body) {
                        try {
                            const body = JSON.parse(options.body);
                            console.log('📝 FETCH: Original request body:', body);
                            
                            // ALWAYS replace the recaptcha token with our token
                            const hadRecaptcha = !!body.recaptcha;
                            if (hadRecaptcha) {
                                console.log('⚠️ FETCH: Request already has recaptcha field:', body.recaptcha.substring(0, 50) + '...');
                                console.log('🔄 FETCH: FORCE replacing existing token with our token');
                            } else {
                                console.log('✅ FETCH: Adding our token to request body');
                            }
                            
                            body.recaptcha = token;
                            options.body = JSON.stringify(body);
                            console.log('🔑 FETCH: Our token preview:', token.substring(0, 50) + '...');
                            methods.push(hadRecaptcha ? 'fetch-override-replace' : 'fetch-override');
                            
                            const finalBody = JSON.parse(options.body);
                            console.log('📤 FETCH: Final request body recaptcha field:', finalBody.recaptcha.substring(0, 50) + '...');
                        } catch (e) {
                            console.log('⚠️ FETCH: Body is not JSON, trying form data approach');
                            // If body is not JSON, try to add token as form data
                            if (typeof options.body === 'string' && !options.body.includes('recaptcha=')) {
                                options.body += (options.body.includes('=') ? '&' : '') + 'recaptcha=' + encodeURIComponent(token);
                                console.log('✅ FETCH: Token added as form data');
                                methods.push('fetch-form-override');
                            }
                        }
                    }
                }
                return originalFetch.call(this, url, options);
            };
            
            // Override XMLHttpRequest
            const originalXHRSend = XMLHttpRequest.prototype.send;
            XMLHttpRequest.prototype.send = function(data) {
                if (this._url && this._url.includes('/Multifactor/SendCode')) {
                    console.log('🔍 XHR: Intercepted SendCode request:', {
                        url: this._url,
                        method: this._method,
                        dataType: typeof data,
                        dataLength: data?.length
                    });
                    
                    console.log('🔑 XHR: Token being used:', token.substring(0, 50) + '...');
                    
                    if (data) {
                        try {
                            const body = JSON.parse(data);
                            console.log('📝 XHR: Original request body:', body);
                            
                            // ALWAYS replace the recaptcha token with our token
                            const hadRecaptcha = !!body.recaptcha;
                            if (hadRecaptcha) {
                                console.log('⚠️ XHR: Request already has recaptcha field:', body.recaptcha.substring(0, 50) + '...');
                                console.log('🔄 XHR: FORCE replacing existing token with our token');
                            } else {
                                console.log('✅ XHR: Adding our token to request body');
                            }
                            
                            body.recaptcha = token;
                            data = JSON.stringify(body);
                            console.log('🔑 XHR: Our token preview:', token.substring(0, 50) + '...');
                            methods.push(hadRecaptcha ? 'xhr-override-replace' : 'xhr-override');
                            
                            const finalBody = JSON.parse(data);
                            console.log('📤 XHR: Final request body recaptcha field:', finalBody.recaptcha.substring(0, 50) + '...');
                        } catch (e) {
                            console.log('⚠️ XHR: Body is not JSON, trying form data approach');
                            if (typeof data === 'string' && !data.includes('recaptcha=')) {
                                data += (data.includes('=') ? '&' : '') + 'recaptcha=' + encodeURIComponent(token);
                                console.log('✅ XHR: Token added as form data');
                                methods.push('xhr-form-override');
                            }
                        }
                    }
                }
                return originalXHRSend.call(this, data);
            };
            
            // Track XHR open to capture URL
            const originalXHROpen = XMLHttpRequest.prototype.open;
            XMLHttpRequest.prototype.open = function(method, url, ...args) {
                this._method = method;
                this._url = url;
                return originalXHROpen.call(this, method, url, ...args);
            };
            
            // Method 5: Monitor all network requests at the page level
            console.log('🌐 Setting up network-level monitoring...');
            
            // Method 6: Try to find and override form submission
            const forms = document.querySelectorAll('form');
            forms.forEach(form => {
                const originalSubmit = form.submit;
                form.submit = function() {
                    // Add hidden input with recaptcha token
                    let recaptchaInput = form.querySelector('input[name="recaptcha"]');
                    if (!recaptchaInput) {
                        recaptchaInput = document.createElement('input');
                        recaptchaInput.type = 'hidden';
                        recaptchaInput.name = 'recaptcha';
                        form.appendChild(recaptchaInput);
                    }
                    recaptchaInput.value = token;
                    methods.push('form-override');
                    return originalSubmit.call(this);
                };
            });
            
            return { 
                success: true, 
                textareaCount: textareas.length,
                methods: methods,
                hasGrecaptcha: !!window.grecaptcha,
                hasGrecaptchaCfg: !!(window.___grecaptcha_cfg && window.___grecaptcha_cfg.clients)
            };
            
        }, token);
        
        console.log(`✅ Token injected using methods: ${result.methods.join(', ')}`);
        console.log(`📊 Injection details: ${result.textareaCount} textareas, grecaptcha: ${result.hasGrecaptcha}, cfg: ${result.hasGrecaptchaCfg}`);
        return { success: true };
        
    } catch (error) {
        console.error('❌ Error injecting token:', error.message);
        return { success: false, error: error.message };
    }
}

// Setup API interception for /Multifactor/SendCode (Optional debugging feature)
async function interceptSendCodeAPI(page) {
    try {
        console.log('🔧 Setting up API interception with Playwright...');
        
        // Use Playwright's route interception (more reliable than Puppeteer's approach)
        await page.route('**/Multifactor/SendCode**', async (route, request) => {
            console.log('📡 Intercepted SendCode request:', {
                url: request.url(),
                method: request.method(),
                headers: request.headers(),
                postData: request.postData()
            });
            
            // Continue with the request and capture response
            const response = await route.fetch();
            
            console.log('📨 SendCode API Response:', {
                url: response.url(),
                status: response.status(),
                statusText: response.statusText()
            });
            
            // Try to get response body
            try {
                const body = await response.text();
                console.log('📨 SendCode Response Body:', body);
            } catch (err) {
                console.log('📨 Could not read response body:', err.message);
            }
            
            // Fulfill the route with the response
            await route.fulfill({ response });
        });
        
        // Also set up response listener for additional monitoring
        page.on('response', (response) => {
            if (response.url().includes('/Multifactor/SendCode')) {
                console.log('📨 SendCode API Response (listener):', {
                    url: response.url(),
                    status: response.status(),
                    statusText: response.statusText()
                });
            }
        });
        
        console.log('✅ Playwright API interception setup successful');
    } catch (error) {
        console.log('⚠️ API interception failed, using response listener only:', error.message);
        
        // Fallback: Use response listener only
        try {
            page.on('response', (response) => {
                if (response.url().includes('/Multifactor/SendCode')) {
                    console.log('📨 SendCode API Response (fallback mode):', {
                        url: response.url(),
                        status: response.status(),
                        statusText: response.statusText()
                    });
                }
            });
            console.log('✅ Fallback API monitoring setup successful');
        } catch (fallbackError) {
            console.log('⚠️ All API monitoring approaches failed (non-critical):', fallbackError.message);
            console.log('📝 Continuing without API monitoring...');
        }
    }
}

export {
    setupBrowser,
    performLogin,
    extractSitekey,
    injectRecaptchaToken,
    interceptSendCodeAPI
};
