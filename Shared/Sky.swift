import SwiftUI

// Local Light stops from packages/tokens/src/sky.ts.
enum Sky {
  case dawn, day, dusk, night
  init(hour: Int) {
    switch hour {
    case 6..<9: self = .dawn
    case 9..<16: self = .day
    case 16..<19: self = .dusk
    default: self = .night
    }
  }
  var gradient: LinearGradient {
    let stops: [Gradient.Stop]
    switch self {
    case .dawn:
      stops = [
        .init(color: Color(red: 0.1804, green: 0.2196, blue: 0.3882), location: 0),
        .init(color: Color(red: 0.4314, green: 0.3765, blue: 0.5373), location: 0.36),
        .init(color: Color(red: 0.7843, green: 0.5569, blue: 0.5176), location: 0.68),
        .init(color: Color(red: 0.9373, green: 0.7569, blue: 0.6275), location: 0.9),
        .init(color: Color(red: 0.9725, green: 0.8549, blue: 0.7529), location: 1),
      ]
    case .day:
      stops = [
        .init(color: Color(red: 0.1608, green: 0.3490, blue: 0.5804), location: 0),
        .init(color: Color(red: 0.3098, green: 0.5098, blue: 0.7412), location: 0.38),
        .init(color: Color(red: 0.5451, green: 0.7059, blue: 0.8627), location: 0.72),
        .init(color: Color(red: 0.7686, green: 0.8627, blue: 0.9412), location: 0.92),
        .init(color: Color(red: 0.8627, green: 0.9176, blue: 0.9608), location: 1),
      ]
    case .dusk:
      stops = [
        .init(color: Color(red: 0.1020, green: 0.0863, blue: 0.2431), location: 0),
        .init(color: Color(red: 0.2745, green: 0.1765, blue: 0.3961), location: 0.34),
        .init(color: Color(red: 0.6078, green: 0.2902, blue: 0.4510), location: 0.66),
        .init(color: Color(red: 0.8745, green: 0.4902, blue: 0.3686), location: 0.88),
        .init(color: Color(red: 0.9490, green: 0.6745, blue: 0.4784), location: 1),
      ]
    case .night:
      stops = [
        .init(color: Color(red: 0.0157, green: 0.0275, blue: 0.0706), location: 0),
        .init(color: Color(red: 0.0431, green: 0.0784, blue: 0.1804), location: 0.44),
        .init(color: Color(red: 0.0824, green: 0.1451, blue: 0.2941), location: 0.8),
        .init(color: Color(red: 0.1294, green: 0.2118, blue: 0.3843), location: 1),
      ]
    }
    return LinearGradient(stops: stops, startPoint: .top, endPoint: .bottom)
  }
}
