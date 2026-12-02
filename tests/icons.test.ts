import { describe, expect, it } from 'vitest';

import { DEVICE_KINDS, DeviceIcon, DeviceLegend } from '../src/components/icons/DeviceIcons';



describe('DeviceIcons', () => {

  it('exports exactly the seven supported kinds in contract order', () => {

    expect(DEVICE_KINDS).toEqual([

      'router',

      'switch',

      'l3switch',

      'firewall',

      'server',

      'pc',

      'printer',

    ]);

  });



  it('has no duplicate kinds', () => {

    expect(new Set(DEVICE_KINDS).size).toBe(DEVICE_KINDS.length);

  });



  it('exports DeviceIcon and DeviceLegend as functions', () => {

    expect(typeof DeviceIcon).toBe('function');

    expect(typeof DeviceLegend).toBe('function');

  });

});
