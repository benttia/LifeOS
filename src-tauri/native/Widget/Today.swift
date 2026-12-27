import Foundation
import SwiftUI
import WidgetKit

private let summaryDomain = "app.lifeos.journal.widget-summary" as CFString
private let calendar: Calendar = {
    var cal = Calendar(identifier: .gregorian)
    cal.timeZone = TimeZone(identifier: "Asia/Shanghai")!
    return cal
}()

struct Counts {
    let total, done, due, late: Int
    let saved: Date

    static func valid(_ values: [String: NSNumber]?, now: Date) -> Counts? {
        guard let values, let at = values["at"], let total = values["total"]?.intValue,
              let done = values["done"]?.intValue, let due = values["due"]?.intValue,
              let late = values["late"]?.intValue, done <= total, min(done, due, late) >= 0
        else { return nil }
        let saved = Date(timeIntervalSince1970: at.doubleValue)
        guard saved <= now, calendar.isDate(saved, inSameDayAs: now) else { return nil }
        return Counts(total: total, done: done, due: due, late: late, saved: saved)
    }
}
struct PageEntry: TimelineEntry {
    let date: Date
    let summary: Counts?
}
struct TodayProvider: TimelineProvider {
    func placeholder(in context: Context) -> PageEntry { PageEntry(date: Date(), summary: nil) }
    func snapshot() -> PageEntry {
        let now = Date()
        CFPreferencesAppSynchronize(summaryDomain)
        let value = CFPreferencesCopyAppValue("today" as CFString, summaryDomain) as? [String: NSNumber]
        return PageEntry(date: now, summary: Counts.valid(value, now: now))
    }
    func getSnapshot(in context: Context, completion: @escaping (PageEntry) -> Void) {
        completion(context.isPreview ? placeholder(in: context) : snapshot())
    }
    func getTimeline(in context: Context, completion: @escaping (Timeline<PageEntry>) -> Void) {
        let first = snapshot()
        let next = calendar.startOfDay(for: first.date).addingTimeInterval(86400)
        let midnight = PageEntry(date: next, summary: nil)
        completion(Timeline(entries: [first,midnight],policy:.after(min(next,first.date.addingTimeInterval(900)))))
    }
}
private func destination(_ target: String) -> URL { URL(string: "lifeos-journal://" + target)! }
struct TodayView: View {
    @Environment(\.widgetFamily) var family
    var entry: PageEntry
    let leaf = Color(red: 0.24,green: 0.37,blue: 0.23)
    let cream = Color(red: 0.97,green: 0.96,blue: 0.91)
    private func label(_ date: Date, _ template: String) -> String {
        let fmt = DateFormatter()
        fmt.locale = Locale(identifier: "zh_CN")
        fmt.calendar = calendar
        fmt.timeZone = calendar.timeZone
        fmt.dateFormat = template
        return fmt.string(from: date)
    }
    var page: some View {
        VStack(alignment: .leading,spacing: 9) {
            HStack {
                Label("今日事项",systemImage:"leaf.fill").font(.headline)
                Spacer(minLength: 2)
                if family != .systemSmall { Text(label(entry.date,"M月d日 · EEE")).font(.caption) }
            }
            if let summary = entry.summary {
                HStack {
                    Text(String(summary.done)+" / "+String(summary.total))
                        .font(.system(size: 28,weight: .medium,design: .serif)).minimumScaleFactor(0.6)
                    Spacer(minLength: 2)
                    Text(summary.total == 0 ? "未安排" : "已完成").font(.caption)
                }
                ProgressView(value: Double(summary.done),total:Double(max(1, summary.total))).tint(leaf)
                if family != .systemSmall {
                    HStack {
                        Link("今天截止 "+String(summary.due), destination:destination("due"))
                        Spacer()
                        Link("已逾期 "+String(summary.late),destination:destination("late"))
                    }.font(.subheadline)
                }
                Text(label(summary.saved,"HH:mm")+" 更新").font(.caption2)
            } else {
                Text(label(entry.date,"M 月 d 日")).font(.title2).fontWeight(.medium)
                Text("打开今日计划 →").font(.callout)
                if family != .systemSmall { Text("LifeOS · 在桌面设置中开启数量摘要").font(.caption) }
            }
            if family == .systemLarge {
                Spacer()
                Divider()
                Link(destination:destination("time")) {Label("查看日程",systemImage:"clock")}
                Link(destination:destination("habits")) {Label("习惯打卡",systemImage:"checkmark.circle")}
                Link(destination:destination("studio")) {Label("继续创作",systemImage:"square.and.pencil")}
            }
        }.frame(maxWidth:.infinity, maxHeight:.infinity, alignment:.leading)
         .foregroundColor(leaf).widgetURL(destination("today"))
    }
    var body: some View {
        if #available(macOS 14.0, *) {
            page.containerBackground(for:.widget) { cream }
        } else {
            page.padding(14).background(cream)
        }
    }
}
#if !WIDGET_TEST
@main struct LifeToday: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind:"app.lifeos.journal.today", provider:TodayProvider()) { entry in
            TodayView(entry:entry)
        }.configurationDisplayName("今日事项")
         .description("查看今日进度、截止提醒，或打开 LifeOS。")
         .supportedFamilies([.systemSmall,.systemMedium,.systemLarge])
    }
}
#endif
