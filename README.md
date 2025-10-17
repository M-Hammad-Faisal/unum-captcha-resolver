# Unum reCAPTCHA v3 Solver - Streamlined Version

A simplified automated solution for solving reCAPTCHA v3 challenges on the Unum platform using 2captcha service, optimized based on 2Captcha support recommendations.

## Features

- **Streamlined Workflow**: Simplified process focusing on core functionality
- **Optimized 2Captcha Integration**: Implements 2Captcha support recommendations
- **Higher Success Rate**: Uses minScore 0.6-0.7 and removes action parameter
- **Automatic Retry Logic**: Reloads page and retries up to 3 times on failure
- **API Interception**: Monitors /Multifactor/SendCode endpoint responses
- **Real-time Monitoring**: Clear progress tracking and result reporting

## Prerequisites

- Node.js (v14 or higher)
- Valid 2captcha API key
- Unum account credentials

## Installation

1. Clone the repository:
```bash
git clone <repository-url>
cd unum-captcha-resolver
```

2. Install dependencies:
```bash
npm install
```

3. Create a `.env` file in the root directory:
```env
CAPTCHA_API_KEY=your_2captcha_api_key_here
USERNAME=your_unum_username
PASSWORD=your_unum_password
```

## Usage

### Run the streamlined solver:
```bash
npm start
```

## Streamlined Workflow

Based on 2Captcha support recommendations, the solver follows this optimized process:

1. **Navigate to Site**: Goes to Unum login page
2. **Enter Credentials**: Inputs username and password
3. **Login**: Performs authentication
4. **Extract Sitekey**: Waits for and extracts reCAPTCHA sitekey
5. **Submit to 2Captcha**: Calls API with minScore 0.6-0.7 (no action parameter)
6. **Poll for Solution**: Waits for captcha token
7. **Inject Token**: Injects token into the site
8. **Intercept API**: Monitors /Multifactor/SendCode endpoint
9. **Click Send Code**: Triggers the send code action
10. **Check Result**: Analyzes API response
11. **Wait for Success**: Looks for email verification input
12. **Retry if Needed**: Reloads and retries up to 3 times on failure

## Key Optimizations

### 2Captcha Configuration
- **Higher minScore**: Uses 0.6-0.7 instead of 0.3 for better success rate
- **No Action Parameter**: Removed as recommended by 2Captcha support
- **Retry with Lower Score**: Falls back to 0.6 on retry attempts

### Error Handling
- **Automatic Retries**: Up to 3 attempts with page reload
- **API Monitoring**: Real-time tracking of SendCode API responses
- **Graceful Degradation**: Continues even if verification input not found

### User Experience
- **Clear Progress**: Step-by-step status updates with emojis
- **Browser Persistence**: Keeps browser open for manual verification code entry
- **Detailed Logging**: Shows API responses and current page state

## Configuration

Key settings in `config/constants.js`:
- **LOGIN_URL**: Unum login page URL
- **SELECTORS**: CSS selectors for page elements
- **TIMEOUTS**: Wait times for various operations

## Troubleshooting

### Common Issues

1. **Low Success Rate**: The solver now uses higher minScore (0.6-0.7) as recommended
2. **API Failures**: Automatic retry logic handles temporary failures
3. **Network Issues**: Built-in error detection and retry mechanisms
4. **Verification Input**: Browser stays open for manual code entry

### Success Indicators
- ✅ Login successful
- ✅ Sitekey extracted
- ✅ Task submitted to 2captcha
- ✅ Captcha solved
- ✅ Token injected successfully
- ✅ Send code API call successful (200 OK)
- ✅ Email verification input appeared

## 2Captcha Reporting

As recommended by 2Captcha support, use their reporting feature for both correct and incorrect answers:
- **Report URL**: https://2captcha.com/2captcha-api#complain
- **Benefits**: Reduces costs for failed solutions and improves accuracy
- **Result**: Better worker assignment and prioritized requests

## License

This project is for educational and testing purposes only. Please ensure compliance with the terms of service of all platforms involved.

## Disclaimer

This tool is intended for legitimate testing and automation purposes. Users are responsible for ensuring their usage complies with applicable terms of service and legal requirements.