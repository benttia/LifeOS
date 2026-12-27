// EventKit access stays in the application process so TCC identifies LifeOS.
#import <AppKit/AppKit.h>
#import <EventKit/EventKit.h>
#import <CommonCrypto/CommonDigest.h>

static NSDictionary *failure(NSString *reason) {
    return @{@"error": reason};
}

static NSString *permission(EKAuthorizationStatus status) {
    if (status == EKAuthorizationStatusNotDetermined) return @"undetermined";
    if (status == EKAuthorizationStatusRestricted) return @"restricted";
    if (@available(macOS 14, *)) {
        if (status == EKAuthorizationStatusFullAccess) return @"authorized";
    }
#if __MAC_OS_X_VERSION_MIN_REQUIRED < 140000
    else {
        if (status == EKAuthorizationStatusAuthorized) return @"authorized";
    }
#endif
    // Write-only does not allow reading. Never query an event on that grant.
    return @"denied";
}

static NSDictionary *emptySnapshot(NSString *status) {
    return @{@"status":status, @"calendars":@[], @"events":@[]};
}

static NSDateFormatter *dateFormat(NSString *format, NSTimeZone *zone) {
    NSDateFormatter *formatter = [NSDateFormatter new];
    formatter.locale = [NSLocale localeWithLocaleIdentifier:@"en_US_POSIX"];
    formatter.timeZone = zone;
    formatter.dateFormat = format;
    formatter.lenient = NO;
    return formatter;
}

static NSString *calendarColor(NSColor *source) {
    NSColor *color = [source colorUsingColorSpace:NSColorSpace.sRGBColorSpace];
    if (!color) return @"#738C74";
    return [NSString stringWithFormat:@"#%02lX%02lX%02lX",
            lround(color.redComponent * 255), lround(color.greenComponent * 255),
            lround(color.blueComponent * 255)];
}

// Server identifiers can contain email addresses. Only export an opaque key.
static NSString *occurrenceKey(NSString *calendarID, NSString *itemID, NSString *slot) {
    NSData *data = [NSJSONSerialization dataWithJSONObject:@[calendarID, itemID, slot] options:0 error:nil];
    unsigned char digest[CC_SHA256_DIGEST_LENGTH];
    CC_SHA256(data.bytes, (CC_LONG)data.length, digest);
    NSMutableString *key = [NSMutableString stringWithString:@"ek_"];
    for (unsigned i = 0; i < CC_SHA256_DIGEST_LENGTH; i++) {
        [key appendFormat:@"%02x", digest[i]];
    }
    return key;
}

// EventKit's floating all-day dates are in the computer's local time zone.
// Preserve those civil dates when adapting them to the LifeOS reporting zone.
static NSArray *eventRows(NSArray<EKEvent *> *events, NSSet *selected, NSDate *start,
                          NSDate *end, NSDateFormatter *civil) {
    NSDateFormatter *local = dateFormat(@"yyyy-MM-dd", NSTimeZone.defaultTimeZone);
    NSDateFormatter *iso = dateFormat(@"yyyy-MM-dd'T'HH:mm:ssXXXXX", civil.timeZone);
    NSMutableDictionary *rows = [NSMutableDictionary new];
    NSMutableDictionary *modified = [NSMutableDictionary new];

    for (EKEvent *event in events) {
        NSString *cal = event.calendar.calendarIdentifier;
        if (!cal || ![selected containsObject:cal] || event.status == EKEventStatusCanceled) continue;
        NSDate *from = event.startDate;
        NSDate *until = event.endDate;
        if (!from || !until) continue;
        if (event.isAllDay) {
            from = [civil dateFromString:[local stringFromDate:from]];
            until = [civil dateFromString:[local stringFromDate:until]];
        }
        if ([from compare:end] != NSOrderedAscending || [until compare:from] == NSOrderedAscending) continue;
        // Zero-duration reminders still belong to the day of their timestamp.
        if ([until compare:start] != NSOrderedDescending && [from compare:start] == NSOrderedAscending) continue;

        NSString *item = event.calendarItemExternalIdentifier;
        if (!item.length) item = event.calendarItemIdentifier;
        if (!item.length) item = event.eventIdentifier;
        if (!item.length) continue;
        NSString *slot = @"";
        if (event.hasRecurrenceRules || event.isDetached || event.occurrenceDate) {
            NSDate *original = event.occurrenceDate ?: event.startDate;
            slot = [(event.isAllDay ? local : iso) stringFromDate:original];
        }
        NSString *key = occurrenceKey(cal, item, slot);
        NSDate *changed = event.lastModifiedDate ?: NSDate.distantPast;
        if (modified[key] && [changed compare:modified[key]] == NSOrderedAscending) continue;
        modified[key] = changed;
        rows[key] = @{@"id":key, @"calendar_id":cal,
                      @"title":event.title.length ? event.title : @"未命名日程",
                      @"start_at":[iso stringFromDate:from], @"end_at":[iso stringFromDate:until],
                      @"all_day":@(event.isAllDay)};
    }
    return [rows.allValues sortedArrayUsingDescriptors:@[
        [NSSortDescriptor sortDescriptorWithKey:@"start_at" ascending:YES],
        [NSSortDescriptor sortDescriptorWithKey:@"id" ascending:YES]
    ]];
}

static NSDictionary *fetchSnapshot(EKEventStore *store, NSArray *ids, NSDate *start,
                                   NSDate *end, NSDateFormatter *civil) {
    NSSet *selected = [NSSet setWithArray:ids];
    NSMutableArray *calendars = [NSMutableArray new];
    NSMutableArray *query = [NSMutableArray new];
    for (EKCalendar *calendar in [store calendarsForEntityType:EKEntityTypeEvent]) {
        NSString *key = calendar.calendarIdentifier;
        if (!key.length) continue;
        [calendars addObject:@{@"id":key, @"title":calendar.title ?: @"未命名日历",
                               @"color":calendarColor(calendar.color)}];
        if ([selected containsObject:key]) [query addObject:calendar];
    }
    [calendars sortUsingDescriptors:@[[NSSortDescriptor sortDescriptorWithKey:@"title" ascending:YES]]];
    NSArray *rows = @[];
    if (query.count > 0) {
        // Widen to include floating events even if the OS uses another time zone.
        NSPredicate *predicate = [store predicateForEventsWithStartDate:[start dateByAddingTimeInterval:-86400]
                                                               endDate:[end dateByAddingTimeInterval:86400]
                                                             calendars:query];
        NSArray *events = [store eventsMatchingPredicate:predicate];
        if (!events) return failure(@"苹果日历暂时不可用，请稍后刷新");
        rows = eventRows(events, selected, start, end, civil);
    }
    return @{@"status":@"authorized", @"calendars":calendars, @"events":rows};
}

static NSDictionary *snapshot(NSDictionary *args, Class storeClass, NSDictionary *info) {
    NSDateFormatter *civil = dateFormat(@"yyyy-MM-dd", [NSTimeZone timeZoneWithName:@"Asia/Shanghai"]);
    NSDate *start = [civil dateFromString:args[@"start"]];
    NSDate *end = [civil dateFromString:args[@"end"]];
    if (!start || !end || ![[civil stringFromDate:start] isEqual:args[@"start"]] ||
        ![[civil stringFromDate:end] isEqual:args[@"end"]] ||
        [end compare:start] != NSOrderedDescending || [end timeIntervalSinceDate:start] > 1096 * 86400) {
        return failure(@"日历日期范围无效，请选择三年以内的日期");
    }
    EKAuthorizationStatus status = [storeClass authorizationStatusForEntityType:EKEntityTypeEvent];
    BOOL canRequest = (status == EKAuthorizationStatusNotDetermined);
    if (@available(macOS 14, *)) canRequest |= (status == EKAuthorizationStatusWriteOnly);
    // Retain the event store longer than any autoreleased calendars or events.
    __attribute__((objc_precise_lifetime)) EKEventStore *store = nil;
    if (canRequest && [args[@"request"] boolValue]) {
        NSString *key = @"NSCalendarsUsageDescription";
        if (@available(macOS 14, *)) key = @"NSCalendarsFullAccessUsageDescription";
        if (![info[key] length]) return failure(@"请使用打包后的 LifeOS.app 连接苹果日历");
        store = [storeClass new];
        dispatch_semaphore_t done = dispatch_semaphore_create(0);
        EKEventStoreRequestAccessCompletionHandler complete = ^(BOOL granted, NSError *error) {
            (void)granted;
            (void)error;
            dispatch_semaphore_signal(done);
        };
        if (@available(macOS 14, *)) {
            [store requestFullAccessToEventsWithCompletion:complete];
        }
#if __MAC_OS_X_VERSION_MIN_REQUIRED < 140000
        else {
            [store requestAccessToEntityType:EKEntityTypeEvent completion:complete];
        }
#endif
        // Only the Tauri blocking worker waits here. The AppKit loop stays available.
        if (dispatch_semaphore_wait(done, dispatch_time(DISPATCH_TIME_NOW, 90 * NSEC_PER_SEC))) {
            return failure(@"日历授权超时，请在系统设置中确认权限后刷新");
        }
        status = [storeClass authorizationStatusForEntityType:EKEntityTypeEvent];
    }
    NSString *state = permission(status);
    if (![state isEqual:@"authorized"]) return emptySnapshot(state);

    if (!store) store = [storeClass new];
    NSDictionary *result;
    @autoreleasepool {
        result = fetchSnapshot(store, args[@"ids"], start, end, civil);
    }
    state = permission([storeClass authorizationStatusForEntityType:EKEntityTypeEvent]);
    return [state isEqual:@"authorized"] ? result : emptySnapshot(state);
}

char *lifeos_calendar(const char *input) {
    @autoreleasepool {
        @try {
            NSData *data = [NSData dataWithBytes:input length:strlen(input)];
            NSDictionary *args = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
            if (!args) return NULL;
            NSDictionary *result = snapshot(args, EKEventStore.class, NSBundle.mainBundle.infoDictionary);
            NSData *json = [NSJSONSerialization dataWithJSONObject:result options:0 error:nil];
            if (!json) return NULL;
            return strndup(json.bytes, json.length);
        } @catch (NSException *exception) {
            // Never propagate Objective-C exceptions or private event details into Rust.
            return NULL;
        }
    }
}

void lifeos_calendar_free(char *result) {
    free(result);
}
