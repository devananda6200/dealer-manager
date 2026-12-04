import type { Config } from 'tailwindcss';
const config: Config = { content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}'], theme: { extend: { colors: { ink: '#172033', brand: '#196f62', cream: '#f8f6ef', coral: '#d66e4c' } } }, plugins: [] };
export default config;
