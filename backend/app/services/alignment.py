import csv
from io import StringIO

from ..schemas import AlignmentSummary, Metrics


def match_events(manual, events, count, tolerance):
    remaining = list(events)
    for ann in sorted(manual, key=lambda item: item.start_sec):
        candidates = [event for event in remaining
                      if abs(ann.start_sec - event.start_sec) <= tolerance
                      or ann.start_sec <= event.end_sec and event.start_sec <= ann.end_sec]
        if candidates:
            remaining.remove(min(candidates, key=lambda event: abs(event.start_sec - ann.start_sec)))
    matched = len(events) - len(remaining)
    difference = count - len(manual)
    delta = f"{difference:+d}" if difference else "0"
    return Metrics(
        manual_count=len(manual), system_count=count, matched_events=matched,
        precision=matched / count if count else 0, recall=matched / len(manual) if manual else 0,
        exact_count_match=difference == 0, within_one_match=abs(difference) <= 1,
        mae_count=abs(difference), error_range=f"系统较人工 {delta} 次",
    )


def compute_alignment(signal_report, annotations, tolerance_sec=2.0):
    metrics = {}
    for name, events, count in [
        ("pause", signal_report.pause_events, signal_report.pause_count),
        ("head_down", signal_report.head_down_events, signal_report.head_down_count),
    ]:
        manual = [item for item in annotations if item.event_type == name]
        metrics[name] = match_events(manual, events, count, tolerance_sec)
    return AlignmentSummary(
        session_id=signal_report.session_id, tolerance_sec=tolerance_sec, metrics=metrics,
        overall_within_one_rate=sum(item.within_one_match for item in metrics.values()) / 2,
        overall_exact_match_rate=sum(item.exact_count_match for item in metrics.values()) / 2,
    )


def excel_text(value):
    return "'" + value if value.lstrip().startswith(("=", "+", "-", "@")) else value


def render_alignment_csv(session, alignment, annotations):
    stream = StringIO(newline="")
    writer = csv.writer(stream)
    writer.writerow(["会话", session.id, "词条", session.term, "容差（秒）", alignment.tolerance_sec])
    writer.writerow([alignment.disclaimer])
    writer.writerow(["事件", "人工次数", "系统次数", "匹配次数", "精确率", "召回率",
                     "次数相同", "相差不超过一次", "绝对误差", "误差范围"])
    labels = {"pause": "停顿", "head_down": "低头"}
    for name, item in alignment.metrics.items():
        writer.writerow([labels[name], item.manual_count, item.system_count, item.matched_events,
                         item.precision, item.recall, item.exact_count_match, item.within_one_match,
                         item.mae_count, item.error_range])
    writer.writerow(["次数相同比例", alignment.overall_exact_match_rate,
                     "相差不超过一次的比例", alignment.overall_within_one_rate])
    writer.writerow(["标注人", "事件", "开始（秒）", "结束（秒）", "备注"])
    for ann in annotations:
        writer.writerow([excel_text(ann.annotator), labels[ann.event_type], ann.start_sec,
                         ann.end_sec, excel_text(ann.note)])
    return stream.getvalue().encode("utf-8-sig")
