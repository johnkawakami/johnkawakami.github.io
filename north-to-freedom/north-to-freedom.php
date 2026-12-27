<?php

/**
 * Plugin Name: North to Freedom
 * Pllugin URI: https://riceball.com/north-to-freedom
 * Description: A browser game about the Underground Railroad. Link with [north-to-freedom].
 * Version: 1.0.0
 * Author: Thaura
 * Text Domain: north-to-freedom
 */

if (!defined('ABSPATH')) {
    exit;
}

// Register shortcode: [north-to-freedom]
add_shortcode('north-to-freedom', 'ntf_shortcode_handler');

function ntf_shortcode_handler($atts = []) {
    $plugin_url = plugin_dir_url(__FILE__);
    $game_url = esc_url($plugin_url . 'index.html');

    return sprintf(
        '<p><a href="%s" target="_blank" rel="noopener">North to Freedom</a></p>',
        $game_url
    );
}
