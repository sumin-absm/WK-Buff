import {bytecodePlugin, defineConfig} from 'electron-vite';
import {resolve} from 'path';

export default defineConfig({
  main : {
    plugins : [ bytecodePlugin() ],
    build : {
      emptyOutDir : true,
    }
  },
  preload : {
    plugins : [ bytecodePlugin() ],
  },
  renderer : {
    build : {
      emptyOutDir : false,
      rollupOptions : {
        input : {
          main : resolve(__dirname, 'src', 'renderer', 'index.html'),
          breakdown : resolve(__dirname, 'src', 'renderer', 'breakdown.html'),
          setting : resolve(__dirname, 'src', 'renderer', 'setting.html'),
          cooldownWindow : resolve(__dirname, 'src', 'renderer', 'cooldownWindow.html'),
          cooldownWinSetting : resolve(__dirname, 'src', 'renderer', 'cooldownWinSetting.html'),
          statWindow : resolve(__dirname, 'src', 'renderer', 'statWindow.html'),
          mechHelper : resolve(__dirname, 'src', 'renderer', 'mechHelper.html'),
        }
      }
    }
  }
});
