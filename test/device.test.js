import test from "node:test"
import assert from "node:assert/strict"
import { device } from "../app/device.js"
const ios = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) ", mac = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/", and = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) "
for (const [name, ua, touch, os, other] of [
  ["iPhone Safari", ios + "Version/26.0 Mobile/15E148 Safari/604.1", 5, "ios", false],
  ["iPhone Chrome", ios + "CriOS/140.0 Mobile/15E148 Safari/604.1", 5, "ios-chrome", false],
  ["iPhone Firefox", ios + "FxiOS/140.0 Mobile/15E148 Safari/604.1", 5, "ios", true],
  ["iPhone in Instagram", ios + "Mobile/15E148 Instagram 390.0", 5, "ios", true],
  ["iPad meldet sich als Mac", mac + "605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15", 5, "ios", false],
  ["Mac Safari", mac + "605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15", 0, "mac", false],
  ["Mac Chrome", mac + "537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36", 0, "desktop", false],
  ["Android Chrome", and + "Chrome/140.0.0.0 Mobile Safari/537.36", 5, "android", false],
  ["Samsung Internet", and + "SamsungBrowser/28.0 Chrome/130.0.0.0 Mobile Safari/537.36", 5, "samsung", false],
  ["Android in Facebook", "Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) AppleWebKit/537.36 Version/4.0 Chrome/140.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/500]", 5, "android", true],
  ["Windows Edge", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0", 10, "desktop", false],
  ["Windows Firefox", "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0", 0, "desktop", true],
]) test("Gerät: " + name, () => assert.deepEqual(device(ua, touch), { os, other }))
