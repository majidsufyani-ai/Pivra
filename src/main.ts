import { isContainer, mountLayout } from './layout';
// several charts: this page only lays out the chart frames; otherwise it is the chart app itself
if (isContainer()) mountLayout(); else import('./app');
