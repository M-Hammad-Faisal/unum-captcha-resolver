import config from '../config/constants.js';

class ApiUtils {
  constructor() {
    this.apiKey = config.API_KEY;
    this.baseUrl = config.API_BASE_URL;
  }

  async submitTask(taskData) {
    try {
      const response = await fetch(`${this.baseUrl}/createTask`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          clientKey: this.apiKey,
          task: taskData,
          softId: 0,
        }),
      });

      const data = await response.json();

      if (data.errorId === 0) {
        return data.taskId;
      } else {
        throw new Error(`API Error: ${data.errorDescription}`);
      }
    } catch (error) {
      throw new Error(`Failed to submit task: ${error.message}`);
    }
  }

  async getTaskResult(taskId) {
    try {
      const response = await fetch(`${this.baseUrl}/getTaskResult`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          clientKey: this.apiKey,
          taskId: taskId,
        }),
      });

      const data = await response.json();

      if (data.errorId === 0) {
        return data;
      } else {
        throw new Error(`API Error: ${data.errorDescription}`);
      }
    } catch (error) {
      throw new Error(`Failed to get task result: ${error.message}`);
    }
  }

  async solveRecaptchaV3(taskData) {
    try {
      console.log("Submitting reCAPTCHA v3 task to 2Captcha...");

      const taskId = await this.submitTask(taskData);
      console.log(`reCAPTCHA v3 task submitted with ID: ${taskId}`);

      // Return task ID for polling by the caller
      return taskId;
    } catch (error) {
      throw new Error(`reCAPTCHA v3 task submission failed: ${error.message}`);
    }
  }

  async pollForSolution(taskId) {
    try {
      console.log(`Polling for solution for task ID: ${taskId}`);
      
      const startTime = Date.now();
      while (Date.now() - startTime < config.SOLVE_TIMEOUT) {
        await new Promise((resolve) => setTimeout(resolve, config.TIMEOUTS.POLLING_INTERVAL));

        const result = await this.getTaskResult(taskId);

        if (result.status === "ready") {
          console.log("Task completed successfully!");
          return result.solution;
        } else if (result.status === "processing") {
          console.log("Task is being processed...");
          continue;
        } else {
          throw new Error(`Unexpected status: ${result.status}`);
        }
      }

      throw new Error("Task solving timeout");
    } catch (error) {
      throw new Error(`Task polling failed: ${error.message}`);
    }
  }

  // Legacy method for backward compatibility
  async solveCaptcha(taskData) {
    // For reCAPTCHA v3, redirect to the new method
    if (taskData.type === "RecaptchaV3TaskProxyless") {
      return await this.solveRecaptchaV3(taskData);
    }

    // Original implementation for other CAPTCHA types
    try {
      console.log("Submitting CAPTCHA task to 2Captcha...");
      const taskId = await this.submitTask(taskData);
      console.log(`Task submitted with ID: ${taskId}`);

      // Poll for result
      const startTime = Date.now();
      while (Date.now() - startTime < config.SOLVE_TIMEOUT) {
        await new Promise((resolve) => setTimeout(resolve, config.TIMEOUTS.POLLING_INTERVAL));

        const result = await this.getTaskResult(taskId);

        if (result.status === "ready") {
          console.log("CAPTCHA solved successfully!");
          return result.solution;
        } else if (result.status === "processing") {
          console.log("CAPTCHA is being processed...");
          continue;
        } else {
          throw new Error(`Unexpected status: ${result.status}`);
        }
      }

      throw new Error("CAPTCHA solving timeout");
    } catch (error) {
      throw new Error(`CAPTCHA solving failed: ${error.message}`);
    }
  }
}

export default ApiUtils;
