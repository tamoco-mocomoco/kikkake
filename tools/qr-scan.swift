import Foundation
import Vision
import CoreGraphics
// 標準入力: 0/1 の行。QRコードとして描いて、読み取れた文字列を表示する
var rows: [[Bool]] = []
while let line = readLine() { if !line.isEmpty { rows.append(line.map { $0 == "1" }) } }
let scale = 8, margin = 4
let n = rows.count, px = (n + margin * 2) * scale
let cs = CGColorSpaceCreateDeviceGray()
let ctx = CGContext(data: nil, width: px, height: px, bitsPerComponent: 8, bytesPerRow: px, space: cs, bitmapInfo: CGImageAlphaInfo.none.rawValue)!
ctx.setFillColor(gray: 1, alpha: 1); ctx.fill(CGRect(x: 0, y: 0, width: px, height: px))
ctx.setFillColor(gray: 0, alpha: 1)
for (y, row) in rows.enumerated() { for (x, dark) in row.enumerated() where dark {
  ctx.fill(CGRect(x: (x + margin) * scale, y: px - (y + margin + 1) * scale, width: scale, height: scale)) } }
let img = ctx.makeImage()!
let req = VNDetectBarcodesRequest()
req.symbologies = [.qr]
try VNImageRequestHandler(cgImage: img, options: [:]).perform([req])
let found = (req.results ?? []).compactMap { $0.payloadStringValue }
print(found.isEmpty ? "READ FAILED" : found.joined(separator: "\n"))
