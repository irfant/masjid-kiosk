import { describe, expect, it } from 'vitest';
import { countPhones, readPhoneCount } from '../src/leases';

const NOW = 1_800_000_000;

describe('countPhones', () => {
  it('phone count is a number from active leases only', () => {
    const text = [
      `${NOW + 1000} aa:bb:cc:00:00:01 10.80.0.21 phone-a 01:aa`,
      `${NOW + 5} aa:bb:cc:00:00:02 10.80.3.250 * *`,
      `${NOW - 1} aa:bb:cc:00:00:03 10.80.0.22 expired *`,
      `${NOW} aa:bb:cc:00:00:04 10.80.0.23 just-expired *`,
      `${NOW + 1000} aa:bb:cc:00:00:05 10.80.4.1 outside *`,
      `${NOW + 1000} aa:bb:cc:00:00:06 192.168.1.5 outside *`,
      `duid 00:01:00:01:aa`,
      `${NOW + 1000} aa:bb:cc:00:00:07 10.80.999.1 bad *`,
      'garbage',
      '',
    ].join('\n');
    expect(countPhones(text, NOW)).toBe(2);
    expect(countPhones('', NOW)).toBe(0);
  });

  it('is null when the file is unreadable', async () => {
    expect(await readPhoneCount('/nonexistent/dnsmasq.leases', NOW)).toBeNull();
  });
});
