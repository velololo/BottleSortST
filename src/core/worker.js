import { generate } from './generator.js';
self.onmessage = ({ data: { params, seed } }) => {
    try {
        self.postMessage({ level: generate(params, seed) });
    } catch (error) {
        self.postMessage({ error: error.message });
    }
};
