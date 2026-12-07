import { generate } from './generator.js';
self.onmessage = ({ data: { params, seed, version } }) => {
    try {
        self.postMessage({ level: generate(params, seed, { version }) });
    } catch (error) {
        self.postMessage({ error: error.message });
    }
};
