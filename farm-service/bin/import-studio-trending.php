<?php
declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

require_once dirname(__DIR__).'/farm.php';
require_once dirname(__DIR__).'/production_feed.php';

/** One verified reference per video. The first accepted owner remains authoritative. */
function importTrendingReferences(PDO $db, array $references, string $date): array
{
    $insert = $db->prepare('INSERT INTO studio_trending_videos
        (video_id, author_uid, metadata, discovered_at) VALUES (?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE video_id = studio_trending_videos.video_id');
    $owner = $db->prepare('SELECT author_uid FROM studio_trending_videos WHERE video_id = ? FOR UPDATE');
    $inserted = 0;
    $db->beginTransaction();
    try {
        foreach ($references as $reference) {
            $video = $reference['video_id'];
            $author = $reference['author_uid'];
            $metadata = [
                'source' => 'tiktok_studio_posts_trending',
                'videoId' => $video,
                'videoAuthorId' => $author,
                'videoAuthorUsername' => $reference['username'],
                'url' => $reference['url'],
            ];
            $insert->execute([$video, $author, json_encode($metadata, JSON_THROW_ON_ERROR), $date]);
            if ($insert->rowCount() === 1) {
                ++$inserted;
            } else {
                $owner->execute([$video]);
                if ($owner->fetchColumn() !== $author) {
                    throw new RuntimeException('Conflicting owner for an existing Trending video');
                }
            }
        }
        $db->commit();
    } catch (Throwable $e) {
        if ($db->inTransaction()) {
            $db->rollBack();
        }
        throw $e;
    }
    return ['verified' => count($references), 'inserted' => $inserted, 'existing' => count($references) - $inserted];
}

function importTrendingPacket(PDO $db, array $packet): array
{
    $date = feedDate($packet['observed_utc'] ?? null);
    $rows = $packet['references'] ?? null;
    if ($date === null || !is_array($rows) || !array_is_list($rows)) {
        throw new InvalidArgumentException('Expected an observation timestamp and a list of public references');
    }
    $byVideo = [];
    foreach ($rows as $ref) {
        $video = $ref['video_id'] ?? null;
        $author = $ref['author_uid'] ?? null;
        $handle = $ref['username'] ?? null;
        if (!is_string($video) || !is_string($author) || feedId($video) === null || feedId($author) === null
            || !is_string($handle) || !preg_match('/\A[A-Za-z0-9._]{1,32}\z/D', $handle)
            || ($ref['url'] ?? null) !== "https://www.tiktok.com/@$handle/video/$video") {
            throw new InvalidArgumentException('Invalid Trending video reference');
        }
        if (isset($byVideo[$video]) && $byVideo[$video]['author_uid'] !== $author) {
            throw new InvalidArgumentException('Two owners in input for the same video');
        }
        $byVideo[$video] = $ref;
    }
    ksort($byVideo, SORT_STRING);
    return importTrendingReferences($db, $byVideo, $date);
}

if (realpath($_SERVER['SCRIPT_FILENAME']) !== __FILE__) {
    return;
}

try {
    $packet = json_decode(stream_get_contents(STDIN), true, 16, JSON_THROW_ON_ERROR);
    $result = importTrendingPacket(database(), $packet);
    echo json_encode($result, JSON_THROW_ON_ERROR).PHP_EOL;
} catch (Throwable $e) {
    fwrite(STDERR, $e->getMessage().PHP_EOL);
    exit(1);
}
