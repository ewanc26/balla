// Must stay first: @noble reads globalThis.crypto at load (see the module).
import './src/lib/cryptoPolyfill';
import { registerRootComponent } from 'expo';
import App from './App';

registerRootComponent(App);
