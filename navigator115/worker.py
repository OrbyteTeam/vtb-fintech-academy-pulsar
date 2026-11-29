import json
import sys

from navigator115.documents import extract_local


def main():
    try:
        try:
            import resource
            resource.setrlimit(resource.RLIMIT_CPU, (15, 15))
            resource.setrlimit(resource.RLIMIT_AS, (768 * 1024 * 1024, 768 * 1024 * 1024))
        except (ImportError, ValueError, OSError):
            pass
        value = extract_local(sys.argv[1])
    except Exception:
        value = {"error": "Документ не удалось прочитать: защищённый, повреждённый или превышает ограничения. Требуется ручная проверка."}
    sys.stdout.write(json.dumps(value, ensure_ascii=False))


if __name__ == "__main__":
    main()
